import type { GrowthRates, StatKey } from './growth.models';
import { advanceSeed, partMinimum, PERCENT_SCALE, RNG_STAT_ORDER, simulateExam, simulateLevelUp } from './deterministic-growth';
import { CampaignRoute, isMountUnlocked, MountAccess } from './optimizer-route';

/**
 * Searches the classes, exams and mounts of one timeline for the highest base stats at the end level, on one
 * known seed. Everything here is plain data and pure functions, so it runs in a worker. Stats are arrays in
 * RNG_STAT_ORDER.
 *
 * The search is a beam search: it is deterministic and never returns less than the player's own legal plan, but
 * it does not prove that a better plan does not exist.
 */

const STATS = RNG_STAT_ORDER.length;
const MAX_STAT = 99;
/** Finished plans that are simplified and compared exactly after the search. */
const FINALISTS = 24;
/** States kept that differ only in the active class. */
const CLASS_CLONES = 2;

export interface OptimizerClass {
  id: number;
  name: string;
  /** First level the class can be reclassed into. */
  reclassLevel: number;
  /** First level its exam can be taken before, or null when it cannot. */
  examLevel: number | null;
  guaranteedExam: boolean;
  /** Base stats granted by passing its exam, or null when the character receives none. */
  floors: number[] | null;
  /** Whether the search may choose it. Other classes only appear in the player's own plan. */
  suggested: boolean;
}

/** A class with a mount and bond level, and the growth rates that gives. */
export interface OptimizerProfile {
  classIndex: number;
  mountId: number | null;
  bondLevel: number | null;
  access: MountAccess;
  /** The player has this mount at this bond level or higher. */
  owned: boolean;
  /** Whether the search may choose it. */
  suggested: boolean;
  /** Growth rates from each level on, ascending; the first entry covers every earlier level. */
  rates: { fromLevel: number; values: number[] }[];
}

export type ClassAction =
  | { kind: 'stay' }
  | { kind: 'reclass'; classIndex: number }
  | { kind: 'exam'; classIndex: number; chance: number; passed: boolean; keepClass: boolean };

/** What happens before one level-up, and the class and mount used for it. */
export interface PlanAction {
  event: ClassAction;
  profile: number;
}

export interface OptimizerRequest {
  /** Persistent seed at the first event after `startLevel`. */
  seed: number;
  startLevel: number;
  endLevel: number;
  stats: number[];
  owned: number[];
  /** Class and mount at `startLevel`. */
  startProfile: number;
  previousExamFailed: boolean;
  classes: OptimizerClass[];
  profiles: OptimizerProfile[];
  /** Stat booster points already planned, applied after the level-up that reaches each level. */
  boosters: { level: number; stats: number[] }[];
  targets: number[];
  route: CampaignRoute;
  part3Level: number | null;
  maxExams: number;
  maxFailures: number;
  /** Highest success rate the player expects to reach for exams that are not guaranteed. */
  maxChance: number;
  currentPlan: PlanAction[] | null;
  /** States kept per exam count, one pass each. A wider pass can miss what a narrower one finds, so the best is kept. */
  beamWidths: number[];
}

export interface PlanStep {
  level: number;
  event: ClassAction;
  profile: number;
  rates: number[];
  floorBoost: number[];
  gains: number[];
  statsAfter: number[];
}

export interface PlanReplay {
  steps: PlanStep[];
  stats: number[];
  exams: number;
  failures: number;
  classChanges: number;
  mountChanges: number;
  /** Rules the plan breaks under the request's settings; empty for a legal plan. */
  violations: string[];
}

export interface OptimizerResult {
  best: PlanReplay;
  /** The player's plan under the same settings, legal or not. */
  current: PlanReplay | null;
  /** The player's plan was already the best found. */
  unchanged: boolean;
  evaluated: number;
}

export function toStatArray(stats: Readonly<Record<StatKey, number>>): number[] {
  return RNG_STAT_ORDER.map((stat) => stats[stat]);
}

export function fromStatArray(values: ArrayLike<number>): GrowthRates {
  return Object.fromEntries(RNG_STAT_ORDER.map((stat, index) => [stat, values[index]])) as GrowthRates;
}

/** The lowest whole success rate that passes this roll. Equality fails, so a roll of exactly 42% needs 43%. */
export function passingChance(roll: number): number {
  return Math.floor(roll / PERCENT_SCALE) + 1;
}

/** One stat: its value. Several: total points less a mild penalty for uneven gaps to 99, in whole numbers. */
export function targetScore(stats: ArrayLike<number>, targets: readonly number[]): number {
  if (targets.length === 1) return stats[targets[0]];
  let score = 0;
  for (const stat of targets) {
    const gap = MAX_STAT - stats[stat];
    score += 1980 * stats[stat] - 7 * gap * gap;
  }
  return score;
}

/** Packs the comparison into one integer: score, then fewer failures, exams and changes, then the other stats. */
function rankOf(score: number, failures: number, exams: number, changes: number, rest: number): number {
  return (((score * 8 + 7 - failures) * 128 + 127 - exams) * 512 + 511 - changes) * 1024 + rest;
}

function otherTotal(stats: ArrayLike<number>, targets: readonly number[]): number {
  let total = 0;
  for (let stat = 0; stat < STATS; stat++) if (!targets.includes(stat)) total += stats[stat];
  return total;
}

export function planRank(request: OptimizerRequest, plan: PlanReplay): number {
  return rankOf(targetScore(plan.stats, request.targets), Math.min(7, plan.failures), Math.min(127, plan.exams),
    plan.classChanges + plan.mountChanges, otherTotal(plan.stats, request.targets));
}

export function ratesAt(profile: OptimizerProfile, level: number): number[] {
  let values = profile.rates[0].values;
  for (const band of profile.rates) if (band.fromLevel <= level) values = band.values;
  return values;
}

/** Arriving on the zero-growth base mount with a new class is part of the class change, not a mount change. */
function mountChanged(from: OptimizerProfile, to: OptimizerProfile): boolean {
  if (to.mountId === null || (from.mountId === to.mountId && from.bondLevel === to.bondLevel)) return false;
  return from.classIndex === to.classIndex || to.access !== 'base';
}

function changeCost(from: OptimizerProfile, to: OptimizerProfile): number {
  return (from.classIndex === to.classIndex ? 0 : 1) + (mountChanged(from, to) ? 1 : 0);
}

function floorBoostFor(unitClass: OptimizerClass, stats: ArrayLike<number>): number[] {
  return Array.from({ length: STATS }, (_, stat) => unitClass.floors
    ? Math.max(0, Math.min(MAX_STAT, unitClass.floors[stat]) - stats[stat]) : 0);
}

/**
 * Plays a plan through the same engine as the Planner, without the search's caches, and lists every rule it breaks.
 * Illegal plans are still played to the end so they can be shown for comparison.
 */
export function replayPlan(request: OptimizerRequest, actions: readonly PlanAction[]): PlanReplay {
  const { classes, profiles } = request;
  const violations: string[] = [];
  const owned = new Set(request.owned);
  const steps: PlanStep[] = [];
  const stats = [...request.stats];
  let seed = request.seed;
  let current = profiles[request.startProfile];
  let failedBefore = request.previousExamFailed;
  let exams = 0;
  let failures = 0;
  let classChanges = 0;
  let mountChanges = 0;

  actions.forEach((action, index) => {
    const level = request.startLevel + 1 + index;
    const report = (message: string) => violations.push(`Lv ${level}: ${message}`);
    const { event } = action;
    const profile = profiles[action.profile];
    let classIndex = current.classIndex;
    let floorBoost: number[] = new Array(STATS).fill(0);
    let failed = false;

    if (event.kind === 'reclass') {
      const unitClass = classes[event.classIndex];
      if (!owned.has(event.classIndex)) report(`${unitClass.name} has not been unlocked.`);
      if (level < unitClass.reclassLevel) report(`${unitClass.name} needs Lv ${unitClass.reclassLevel}.`);
      classIndex = event.classIndex;
    } else if (event.kind === 'exam') {
      const unitClass = classes[event.classIndex];
      const result = simulateExam(seed, event.chance);
      exams++;
      if (owned.has(event.classIndex)) report(`${unitClass.name} is already unlocked.`);
      if (unitClass.examLevel === null) report(`the ${unitClass.name} exam needs Part 3.`);
      else if (level < unitClass.examLevel) report(`the ${unitClass.name} exam needs Lv ${unitClass.examLevel}.`);
      if (result.passed !== event.passed) report(`the ${unitClass.name} exam would ${result.passed ? 'pass' : 'fail'} at ${event.chance}%.`);
      if (event.passed) {
        const needed = passingChance(result.roll);
        if (!unitClass.guaranteedExam && needed > request.maxChance) {
          report(`the ${unitClass.name} exam needs ${needed}%, above your ${request.maxChance}% limit.`);
        }
        floorBoost = floorBoostFor(unitClass, stats);
        owned.add(event.classIndex);
        if (!event.keepClass) classIndex = event.classIndex;
      } else {
        failed = true;
        failures++;
        if (failedBefore) report('two failed exams in a row.');
        if (event.chance < 1) report('a failed exam needs a chance of at least 1%.');
      }
      seed = advanceSeed(seed);
    }
    failedBefore = failed;

    if (profile.classIndex !== classIndex) report(`the class should be ${classes[classIndex].name}.`);
    if (!isMountUnlocked(profile.access, request.route, request.part3Level, level)) report('the mount is not available yet on this route.');
    if (!profile.owned) report('the mount or bond level is not enabled in your settings.');

    for (let stat = 0; stat < STATS; stat++) stats[stat] += floorBoost[stat];
    const rates = ratesAt(profile, level);
    const room = stats.map((value) => Math.max(0, MAX_STAT - value));
    const result = simulateLevelUp(seed, fromStatArray(rates), fromStatArray(room), minimumAt(request, level));
    seed = result.seedAfter;
    const gains = toStatArray(result.finalGains);
    const boosters = request.boosters.find((entry) => entry.level === level)?.stats;
    for (let stat = 0; stat < STATS; stat++) stats[stat] = Math.min(MAX_STAT, stats[stat] + gains[stat] + (boosters?.[stat] ?? 0));

    if (current.classIndex !== profile.classIndex) classChanges++;
    if (mountChanged(current, profile)) mountChanges++;
    current = profile;
    steps.push({ level, event, profile: action.profile, rates, floorBoost, gains, statsAfter: [...stats] });
  });

  if (actions.length !== request.endLevel - request.startLevel) violations.push(`The plan does not reach Lv ${request.endLevel}.`);
  if (exams > request.maxExams) violations.push(`${exams} exams, above your limit of ${request.maxExams}.`);
  if (failures > request.maxFailures) violations.push(`${failures} failed exams, above your limit of ${request.maxFailures}.`);
  return { steps, stats, exams, failures, classChanges, mountChanges, violations };
}

function minimumAt(request: OptimizerRequest, level: number): number {
  return partMinimum(request.part3Level !== null && level >= request.part3Level ? 3 : 1);
}

interface Node {
  stats: Uint8Array;
  ownership: number;
  profile: number;
  exams: number;
  failures: number;
  failed: boolean;
  changes: number;
  rank: number;
  order: number;
  parent: Node | null;
  event: ClassAction;
}

/** Profiles of one class with the same growth rates, which always gain the same stats. */
interface Choice {
  rates: number;
  profiles: number[];
}

/** A set of unlocked classes, and how it was first reached: one class added to another set. */
interface Ownership {
  classes: number[];
  has: Set<number>;
  parent: number;
  added: number;
}

/** What one class could gain at each level index: its best mount's gains and their value. */
interface ClassOutlook {
  values: Uint16Array;
  gains: Uint8Array;
}

/** The best of several classes at each level index, and the gains still to come after each index. */
interface Outlook extends ClassOutlook {
  ahead: Uint16Array;
}

const STAY: ClassAction = { kind: 'stay' };

/** The best states for one number of exams taken. */
class Bucket {
  private nodes: Node[] = [];
  private index = new Map<number, Node>();
  private cutoff = -Infinity;
  private order = 0;

  constructor(private readonly width: number) {}

  accepts(rank: number): boolean {
    return rank > this.cutoff;
  }

  add(node: Omit<Node, 'order'>, classIndex: number, classOf: (profile: number) => number): void {
    let hash = Math.imul(node.ownership + 1, 0x9e3779b1) ^ Math.imul(classIndex + 1, 0x85ebca6b) ^ (node.failures * 2 + (node.failed ? 1 : 0));
    for (let stat = 0; stat < STATS; stat++) hash = Math.imul(hash ^ node.stats[stat], 0x01000193) ^ (hash >>> 15);
    for (let found = this.index.get(hash); found; found = this.index.get(hash)) {
      if (found.ownership === node.ownership && classOf(found.profile) === classIndex && found.failures === node.failures
        && found.failed === node.failed && sameStats(found.stats, node.stats)) {
        if (node.rank > found.rank) Object.assign(found, node);
        return;
      }
      hash = (hash + 1) | 0;
    }
    const added: Node = { ...node, order: this.order++ };
    this.index.set(hash, added);
    this.nodes.push(added);
    if (this.nodes.length >= this.width * 6) this.compact();
  }

  /** Drops the lowest-ranked states once far more than needed have been collected. */
  private compact(): void {
    this.nodes = this.select(this.width * 2);
    this.cutoff = this.nodes.reduce((lowest, node) => Math.min(lowest, node.rank), Infinity);
    const kept = new Set(this.nodes);
    for (const [hash, node] of this.index) if (!kept.has(node)) this.index.delete(hash);
  }

  /** The best `count` states, limiting near-copies and how many share the same unlocked classes. */
  select(count = this.width): Node[] {
    const sorted = [...this.nodes].sort((first, second) => second.rank - first.rank || first.order - second.order);
    if (sorted.length <= count) return sorted;
    const perOwnership = Math.ceil(count / 4);
    const ownerships = new Map<number, number>();
    const copies = new Map<string, number>();
    const chosen: Node[] = [];
    const spare: Node[] = [];
    for (const node of sorted) {
      if (chosen.length >= count) break;
      const copyKey = `${node.ownership}|${node.stats.join()}`;
      const copy = copies.get(copyKey) ?? 0;
      if (copy >= CLASS_CLONES) continue;
      copies.set(copyKey, copy + 1);
      const shared = ownerships.get(node.ownership) ?? 0;
      if (shared >= perOwnership) {
        spare.push(node);
        continue;
      }
      ownerships.set(node.ownership, shared + 1);
      chosen.push(node);
    }
    for (const node of spare) {
      if (chosen.length >= count) break;
      chosen.push(node);
    }
    return chosen;
  }
}

function sameStats(first: Uint8Array, second: Uint8Array): boolean {
  for (let stat = 0; stat < STATS; stat++) if (first[stat] !== second[stat]) return false;
  return true;
}

/** One pass of the search at one beam width. */
class SearchPass {
  readonly totalLevels: number;
  private depth = 0;
  private evaluatedCount = 0;
  private buckets: Node[][];
  private readonly examLimit: number;
  private readonly seeds: number[] = [];
  private readonly examRolls: number[] = [];
  private readonly rateVectors: number[][] = [];
  private readonly rateRecords: GrowthRates[] = [];
  /** Highest gain each rate vector can give per stat, used to tell when a cap can matter. */
  private readonly rateLimits: number[][] = [];
  /** By level index, then class. */
  private readonly choices: Choice[][][] = [];
  private readonly uncapped: (Uint8Array | undefined)[];
  private readonly capped = new Map<number, Uint8Array>();
  private readonly ownerships: Ownership[] = [];
  private readonly ownershipIds = new Map<string, number>();
  private readonly ownershipWith = new Map<number, number>();
  /** Points still to come from planned boosters after each level index. */
  private readonly boostersAfter: number[][] = [];
  private readonly boosterAt: (number[] | undefined)[] = [];
  private readonly outlooks = new Map<number, Outlook>();
  private readonly classOutlooks = new Map<number, ClassOutlook>();
  private readonly isTarget: boolean[];

  constructor(private readonly request: OptimizerRequest, private readonly beamWidth: number) {
    const { startLevel, endLevel, profiles } = request;
    this.totalLevels = endLevel - startLevel;
    if (this.totalLevels < 1) throw new Error('There are no levels left to optimize.');
    if (!request.targets.length) throw new Error('Choose at least one stat to optimize.');
    this.examLimit = Math.max(0, Math.min(request.maxExams, this.totalLevels));
    this.isTarget = RNG_STAT_ORDER.map((_, stat) => request.targets.includes(stat));

    for (let slot = 0, seed = request.seed; slot < this.totalLevels + this.examLimit + 1; slot++) {
      this.seeds.push(seed);
      this.examRolls.push(simulateExam(seed, 100).roll);
      seed = advanceSeed(seed);
    }

    const rateIds = new Map<string, number>();
    for (let index = 0; index < this.totalLevels; index++) {
      const level = startLevel + 1 + index;
      const byClass: Choice[][] = request.classes.map(() => []);
      profiles.forEach((profile, profileIndex) => {
        if (!profile.owned || !(profile.suggested || profileIndex === request.startProfile)
          || !isMountUnlocked(profile.access, request.route, request.part3Level, level)) return;
        const values = ratesAt(profile, level);
        const key = values.join();
        let rates = rateIds.get(key);
        if (rates === undefined) {
          rates = this.rateVectors.length;
          rateIds.set(key, rates);
          this.rateVectors.push(values);
          this.rateRecords.push(fromStatArray(values));
          this.rateLimits.push(values.map((rate) => Math.max(1, Math.ceil(Math.max(0, rate) / 100))));
        }
        const list = byClass[profile.classIndex];
        const same = list.find((choice) => choice.rates === rates);
        if (same) same.profiles.push(profileIndex);
        else list.push({ rates, profiles: [profileIndex] });
      });
      this.choices.push(byClass);
      this.boosterAt.push(request.boosters.find((entry) => entry.level === level)?.stats);
    }
    this.uncapped = new Array(this.totalLevels * (this.examLimit + 1) * this.rateVectors.length);
    for (let index = this.totalLevels, total = new Array(STATS).fill(0); index >= 0; index--) {
      this.boostersAfter[index] = total;
      if (index > 0) total = total.map((value, stat) => value + (this.boosterAt[index - 1]?.[stat] ?? 0));
    }

    const startClass = profiles[request.startProfile].classIndex;
    let ownership = this.internOwnership([startClass]);
    for (const classIndex of request.owned) if (classIndex !== startClass) ownership = this.withClass(ownership, classIndex);
    this.buckets = [[{
      stats: Uint8Array.from(request.stats), ownership, profile: request.startProfile, exams: 0, failures: 0,
      failed: request.previousExamFailed, changes: 0, rank: 0, order: 0, parent: null, event: STAY,
    }]];
  }

  get level(): number {
    return this.request.startLevel + this.depth;
  }

  get evaluated(): number {
    return this.evaluatedCount;
  }

  /** Searches one more level. Returns false once the end level is reached. */
  step(): boolean {
    if (this.depth >= this.totalLevels) return false;
    const next = Array.from({ length: this.examLimit + 1 }, () => new Bucket(this.beamWidth));
    for (const nodes of this.buckets) for (const node of nodes) this.expand(node, next);
    this.buckets = next.map((bucket) => bucket.select());
    this.depth++;
    if (!this.buckets.some((nodes) => nodes.length)) throw new Error(`No legal class or mount is available at Lv ${this.level}.`);
    return this.depth < this.totalLevels;
  }

  /** Compares the finished plans with the player's own plan and with simply staying in the current class. */
  finish(): OptimizerResult {
    const { request } = this;
    const current = request.currentPlan && replayPlan(request, request.currentPlan);
    let best: PlanReplay | null = current && !current.violations.length ? current : null;
    let bestRank = best ? planRank(request, best) : -Infinity;
    const consider = (actions: readonly PlanAction[]) => {
      const plan = replayPlan(request, actions);
      if (plan.violations.length) return false;
      const rank = planRank(request, plan);
      if (rank > bestRank) {
        best = plan;
        bestRank = rank;
      }
      return true;
    };

    const stay = this.stayPlan();
    if (stay) consider(stay);
    const finished = this.buckets.flat().sort((first, second) => second.rank - first.rank || first.order - second.order);
    for (const node of finished.slice(0, FINALISTS)) {
      const actions = this.actionsOf(node);
      if (!consider(actions)) throw new Error('The optimized plan failed verification. Please report this.');
      consider(simplifyPlan(request, actions));
    }
    if (!best) throw new Error('No legal plan was found with these settings.');
    return { best, current, unchanged: best === current, evaluated: this.evaluatedCount };
  }

  private expand(node: Node, next: Bucket[]): void {
    const { request } = this;
    const index = this.depth;
    const level = request.startLevel + 1 + index;
    const active = request.profiles[node.profile].classIndex;
    const byClass = this.choices[index];

    this.tryClass(node, next, node.stats, active, node.ownership, 0, STAY);
    for (const classIndex of this.ownerships[node.ownership].classes) {
      const unitClass = request.classes[classIndex];
      if (classIndex === active || !unitClass.suggested || level < unitClass.reclassLevel || !byClass[classIndex].length) continue;
      this.tryClass(node, next, node.stats, classIndex, node.ownership, 0, { kind: 'reclass', classIndex });
    }

    if (node.exams >= this.examLimit) return;
    const roll = this.examRolls[index + node.exams];
    const needed = passingChance(roll);
    const owned = this.ownerships[node.ownership].has;
    let failClass = -1;
    request.classes.forEach((unitClass, classIndex) => {
      if (!unitClass.suggested || owned.has(classIndex) || unitClass.examLevel === null || level < unitClass.examLevel) return;
      // A demanding class is the most believable one to fail.
      if (!unitClass.guaranteedExam && (failClass < 0 || unitClass.examLevel >= request.classes[failClass].examLevel!)) failClass = classIndex;
      if (!unitClass.guaranteedExam && needed > request.maxChance) return;
      const chance = unitClass.guaranteedExam ? 100 : needed;
      let stats = node.stats;
      const { floors } = unitClass;
      if (floors && floors.some((floor, stat) => floor > node.stats[stat])) {
        const boost = floorBoostFor(unitClass, stats);
        stats = stats.map((value, stat) => value + boost[stat]);
      }
      const ownership = this.withClass(node.ownership, classIndex);
      if (byClass[classIndex].length) {
        this.tryClass(node, next, stats, classIndex, ownership, 1, { kind: 'exam', classIndex, chance, passed: true, keepClass: false });
      }
      this.tryClass(node, next, stats, active, ownership, 1, { kind: 'exam', classIndex, chance, passed: true, keepClass: true });
    });
    const failing = needed - 1;
    if (failClass >= 0 && !node.failed && node.failures < request.maxFailures && failing >= 1) {
      this.tryClass(node, next, node.stats, active, node.ownership, 1,
        { kind: 'exam', classIndex: failClass, chance: Math.min(99, failing), passed: false, keepClass: false });
    }
  }

  private tryClass(
    node: Node, next: Bucket[], before: Uint8Array, classIndex: number, ownership: number, examCount: number, event: ClassAction,
  ): void {
    const { request } = this;
    const index = this.depth;
    const exams = node.exams + examCount;
    const failed = event.kind === 'exam' && !event.passed;
    const failures = node.failures + (failed ? 1 : 0);
    const from = request.profiles[node.profile];
    const outlook = this.outlookOf(ownership, exams);
    const boosters = this.boosterAt[index];
    const boostersLeft = this.boostersAfter[index + 1];
    const base = (index + 1) * STATS;
    for (const choice of this.choices[index][classIndex]) {
      this.evaluatedCount++;
      const gains = this.gainsFor(index, exams, choice.rates, before);
      let profile = choice.profiles[0];
      let cost = changeCost(from, request.profiles[profile]);
      for (let option = 1; option < choice.profiles.length && cost > 0; option++) {
        const other = changeCost(from, request.profiles[choice.profiles[option]]);
        if (other < cost) {
          profile = choice.profiles[option];
          cost = other;
        }
      }

      // Rank by where the plan would end with the classes it has: exact rolls, ignoring only future caps.
      let score = 0;
      let rest = 0;
      for (let stat = 0; stat < STATS; stat++) {
        const value = Math.min(MAX_STAT, before[stat] + gains[stat] + (boosters ? boosters[stat] : 0) + outlook[base + stat] + boostersLeft[stat]);
        if (!this.isTarget[stat]) rest += value;
        else if (request.targets.length === 1) score = value;
        else score += 1980 * value - 7 * (MAX_STAT - value) * (MAX_STAT - value);
      }
      const changes = node.changes + cost;
      const rank = rankOf(score, failures, exams, changes, rest);
      if (!next[exams].accepts(rank)) continue;
      const stats = new Uint8Array(STATS);
      for (let stat = 0; stat < STATS; stat++) stats[stat] = Math.min(MAX_STAT, before[stat] + gains[stat] + (boosters ? boosters[stat] : 0));
      next[exams].add({ stats, ownership, profile, exams, failures, failed, changes, rank, parent: node, event },
        classIndex, (other) => request.profiles[other].classIndex);
    }
  }

  /** Level-up gains, cached. Room only matters up to what the rates could gain, so most levels share one entry. */
  private gainsFor(index: number, exams: number, rates: number, stats: Uint8Array): Uint8Array {
    const limits = this.rateLimits[rates];
    let code = 0;
    let free = true;
    for (let stat = 0; stat < STATS; stat++) {
      const room = MAX_STAT - stats[stat];
      const usable = room < limits[stat] ? room : limits[stat];
      if (usable < limits[stat]) free = false;
      code = code * 4 + Math.min(3, usable);
    }
    const key = (index * (this.examLimit + 1) + exams) * this.rateVectors.length + rates;
    if (free) return this.uncapped[key] ??= this.simulate(index, exams, rates, null);
    const cappedKey = key * 262144 + code;
    let gains = this.capped.get(cappedKey);
    if (!gains) {
      gains = this.simulate(index, exams, rates, stats);
      this.capped.set(cappedKey, gains);
    }
    return gains;
  }

  private simulate(index: number, exams: number, rates: number, stats: Uint8Array | null): Uint8Array {
    const room = fromStatArray(Array.from({ length: STATS }, (_, stat) => stats ? MAX_STAT - stats[stat] : MAX_STAT));
    const result = simulateLevelUp(this.seeds[index + exams], this.rateRecords[rates], room,
      minimumAt(this.request, this.request.startLevel + 1 + index));
    return Uint8Array.from(toStatArray(result.finalGains));
  }

  /**
   * Gains still to come after each level index if no more exams are taken and every level uses the unlocked class
   * and mount that raises the most target stats. Used only to order states, never to rule a plan out. Built by adding
   * one class to a smaller set; earlier levels are left empty because the search never looks back.
   */
  private outlookOf(ownership: number, exams: number): Uint16Array {
    return this.fullOutlook(ownership, exams).ahead;
  }

  private fullOutlook(ownership: number, exams: number): Outlook {
    const key = ownership * (this.examLimit + 1) + exams;
    const known = this.outlooks.get(key);
    if (known) return known;
    const { parent, added } = this.ownerships[ownership];
    const extra = this.classOutlook(added, exams);
    const base = parent < 0 ? null : this.fullOutlook(parent, exams);
    const values = base ? base.values.slice() : extra.values;
    const gains = base ? base.gains.slice() : extra.gains;
    const ahead = new Uint16Array((this.totalLevels + 1) * STATS);
    for (let index = this.totalLevels - 1; index > this.depth; index--) {
      const at = index * STATS;
      if (base && extra.values[index] > values[index]) {
        values[index] = extra.values[index];
        for (let stat = 0; stat < STATS; stat++) gains[at + stat] = extra.gains[at + stat];
      }
      for (let stat = 0; stat < STATS; stat++) ahead[at + stat] = ahead[at + STATS + stat] + gains[at + stat];
    }
    const outlook = { values, gains, ahead };
    this.outlooks.set(key, outlook);
    return outlook;
  }

  private classOutlook(classIndex: number, exams: number): ClassOutlook {
    const key = classIndex * (this.examLimit + 1) + exams;
    const known = this.classOutlooks.get(key);
    if (known) return known;
    const values = new Uint16Array(this.totalLevels);
    const gains = new Uint8Array(this.totalLevels * STATS);
    for (let index = this.depth + 1; index < this.totalLevels; index++) {
      if (this.request.startLevel + 1 + index < this.request.classes[classIndex].reclassLevel) continue;
      for (const choice of this.choices[index][classIndex]) {
        const simulated = this.uncapped[(index * (this.examLimit + 1) + exams) * this.rateVectors.length + choice.rates]
          ??= this.simulate(index, exams, choice.rates, null);
        let value = 1;
        for (let stat = 0; stat < STATS; stat++) value += simulated[stat] * (this.isTarget[stat] ? 64 : 1);
        if (value > values[index]) {
          values[index] = value;
          gains.set(simulated, index * STATS);
        }
      }
    }
    const outlook = { values, gains };
    this.classOutlooks.set(key, outlook);
    return outlook;
  }

  private internOwnership(classes: number[], parent = -1, added = classes[0]): number {
    const sorted = [...classes].sort((first, second) => first - second);
    const key = sorted.join();
    let id = this.ownershipIds.get(key);
    if (id === undefined) {
      id = this.ownerships.length;
      this.ownershipIds.set(key, id);
      this.ownerships.push({ classes: sorted, has: new Set(sorted), parent, added });
    }
    return id;
  }

  private withClass(ownership: number, classIndex: number): number {
    const key = ownership * this.request.classes.length + classIndex;
    let id = this.ownershipWith.get(key);
    if (id === undefined) {
      id = this.internOwnership([...this.ownerships[ownership].classes, classIndex], ownership, classIndex);
      this.ownershipWith.set(key, id);
    }
    return id;
  }
  private stayPlan(): PlanAction[] | null {
    const { request } = this;
    const classIndex = request.profiles[request.startProfile].classIndex;
    const actions: PlanAction[] = [];
    let profile = request.startProfile;
    for (let index = 0; index < this.totalLevels; index++) {
      const legal = this.choices[index][classIndex].flatMap((choice) => choice.profiles);
      if (!legal.includes(profile)) {
        const base = legal.find((option) => ['none', 'base'].includes(request.profiles[option].access));
        if (base === undefined) return null;
        profile = base;
      }
      actions.push({ event: STAY, profile });
    }
    return actions;
  }

  private actionsOf(node: Node): PlanAction[] {
    const actions: PlanAction[] = [];
    for (let current = node; current.parent; current = current.parent) actions.unshift({ event: current.event, profile: current.profile });
    return actions;
  }
}

/**
 * Removes class and mount changes that do not affect any stat: keeps the exams and every level's gains, and picks the
 * classes and mounts giving those same gains with the fewest changes.
 */
export function simplifyPlan(request: OptimizerRequest, actions: readonly PlanAction[]): PlanAction[] {
  const { profiles, classes } = request;
  const replay = replayPlan(request, actions);
  const owned = new Set([...request.owned, profiles[request.startProfile].classIndex]);
  let seed = request.seed;
  let before = request.stats;
  let costs = new Map<number, number>([[request.startProfile, 0]]);
  const history: Map<number, { from: number; event: ClassAction }>[] = [];

  for (const step of replay.steps) {
    const { event, level } = step;
    if (event.kind === 'exam') {
      seed = advanceSeed(seed);
      if (event.passed) owned.add(event.classIndex);
    }
    const stats = before.map((value, stat) => value + step.floorBoost[stat]);
    const room = fromStatArray(stats.map((value) => MAX_STAT - value));
    const sameGains = new Map<string, boolean>();
    const next = new Map<number, number>();
    const links = new Map<number, { from: number; event: ClassAction }>();
    profiles.forEach((profile, index) => {
      if (index !== step.profile && (!profile.owned || !profile.suggested || !owned.has(profile.classIndex)
        || !isMountUnlocked(profile.access, request.route, request.part3Level, level))) return;
      const rates = ratesAt(profile, level);
      const key = rates.join();
      let same = sameGains.get(key);
      if (same === undefined) {
        const gains = toStatArray(simulateLevelUp(seed, fromStatArray(rates), room, minimumAt(request, level)).finalGains);
        same = gains.every((gain, stat) => gain === step.gains[stat]);
        sameGains.set(key, same);
      }
      if (!same) return;
      for (const [from, cost] of costs) {
        const changed = profiles[from].classIndex !== profile.classIndex;
        let link: ClassAction = event.kind === 'exam' ? event : STAY;
        if (event.kind === 'exam' && event.passed) {
          if (changed && profile.classIndex !== event.classIndex) continue;
          link = { ...event, keepClass: !changed };
        } else if (changed) {
          const target = classes[profile.classIndex];
          if (event.kind === 'exam' || level < target.reclassLevel || !target.suggested) continue;
          link = { kind: 'reclass', classIndex: profile.classIndex };
        }
        const total = cost + changeCost(profiles[from], profile);
        if (total < (next.get(index) ?? Infinity)) {
          next.set(index, total);
          links.set(index, { from, event: link });
        }
      }
    });
    history.push(links);
    costs = next;
    before = step.statsAfter;
    seed = advanceSeed(seed);
  }

  let last = -1;
  let lowest = Infinity;
  for (const [profile, cost] of costs) {
    if (cost < lowest) {
      last = profile;
      lowest = cost;
    }
  }
  const result: PlanAction[] = [];
  for (let index = history.length - 1; index >= 0; index--) {
    const link = history[index].get(last)!;
    result.unshift({ event: link.event, profile: last });
    last = link.from;
  }
  return result;
}

/** Runs every pass, one level at a time so callers can report progress or yield between levels. */
export class GrowthSearch {
  private pass: SearchPass;
  private passIndex = 0;
  private finishedEvaluations = 0;
  private best: OptimizerResult | null = null;

  constructor(private readonly request: OptimizerRequest) {
    this.pass = new SearchPass(request, request.beamWidths[0]);
  }

  get level(): number {
    return this.pass.level;
  }

  get evaluated(): number {
    return this.finishedEvaluations + this.pass.evaluated;
  }

  /** From 0 to 1. Later passes keep more states, so they count for more. */
  get progress(): number {
    const widths = this.request.beamWidths;
    const total = widths.reduce((sum, width) => sum + width, 0);
    const before = widths.slice(0, this.passIndex).reduce((sum, width) => sum + width, 0);
    return (before + widths[this.passIndex] * (this.level - this.request.startLevel) / this.pass.totalLevels) / total;
  }

  /** Searches one more level. Returns false once every pass is complete. */
  step(): boolean {
    if (this.pass.step()) return true;
    const result = this.pass.finish();
    if (!this.best || planRank(this.request, result.best) > planRank(this.request, this.best.best)) this.best = result;
    if (this.passIndex + 1 >= this.request.beamWidths.length) return false;
    this.finishedEvaluations += this.pass.evaluated;
    this.pass = new SearchPass(this.request, this.request.beamWidths[++this.passIndex]);
    return true;
  }

  result(): OptimizerResult {
    if (!this.best) throw new Error('The search has not finished.');
    return { ...this.best, evaluated: this.evaluated };
  }
}

/** Runs a whole search at once. */
export function optimizeGrowth(request: OptimizerRequest): OptimizerResult {
  const search = new GrowthSearch(request);
  while (search.step());
  return search.result();
}
