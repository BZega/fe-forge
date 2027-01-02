import { DEFAULT_SETTINGS, predictedMarks } from '../experimental-mapper/deterministic-timeline';
import { canReceiveClassFloor } from '../models/character-restrictions';
import { examUnlockLevel } from '../models/class-levels';
import { partMinimum, simulateExam, simulateLevelUp } from '../models/deterministic-growth';
import { ClassAction, fromStatArray, OptimizerRequest, PlanAction, PlanStep, toStatArray } from '../models/growth-optimizer';
import { characterKey, DEFAULT_MOUNT_BOND_LEVEL, GrowthRates, MAX_BASE_STATS, Mount, MountType, STAT_KEYS, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { CampaignRoute, isMountUnlocked, mountAccess } from '../models/optimizer-route';
import { SIGNATURE_MOUNTS } from '../models/recruitment.models';
import { DeterministicSettings, SeedMapSnapshot } from '../models/seed-save';
import { BoosterCounts, boosterStats, STAT_BOOSTERS, sumBoosters } from '../models/stat-boosters';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { MAX_LEVEL, SeedMap, SeedRow } from '../services/seed-mapper-state.service';
import { buildCatalog, OptimizerCatalog, ProfileRef } from './optimizer-catalog';

/** A problem the player can act on; the message is shown as it is. */
export class OptimizerInputError extends Error {}

/** What the Planner knows about the character, which the optimizer cannot read from the map itself. */
export interface OptimizerContext {
  /** With any growth variant applied. */
  unit: Unit;
  unitName: string;
  usableClasses: readonly UnitClass[];
  isVisibleClass: (unitClass: UnitClass) => boolean;
  mounts: readonly Mount[];
  isVisibleMount: (mount: Mount) => boolean;
  mountTypeOf: (className: string) => MountType;
  /** Class bonuses included in the stats the player entered. */
  startingBonus: GrowthRates;
  /** Classes owned before the first exam. */
  startingClassIds: readonly number[];
}

export type PlannedEvent =
  | { kind: 'reclass'; classId: number }
  | { kind: 'exam'; classId: number; chance: number; passed: boolean; keepClass: boolean };

export interface SourceLevel {
  level: number;
  view: SectionView;
  rowIndex: number;
  row: SeedRow;
  event: PlannedEvent | null;
  classId: number;
  mountId: number | null;
  bondLevel: number | null;
  boosters: BoosterCounts;
  /** The part of `boosters` the Planner applies after the exam at the start of the next branch. */
  branchBoosters: BoosterCounts;
}

/** One timeline, through all its branches, as a single list of levels. */
export interface TimelineSource {
  map: SeedMap;
  view: SectionView;
  start: ProfileRef;
  startLevel: number;
  startBoosters: BoosterCounts;
  levels: SourceLevel[];
  /** The last level the player recorded rather than predicted, or the starting level. */
  recordedLevel: number;
  /** Levels with two exams or reclasses before them, which one timeline row cannot hold. */
  doubledLevels: number[];
}

export function captureTimeline(mapper: SeedMapperPageComponent): TimelineSource | null {
  const view = mapper.focusedTimeline();
  if (!view) return null;
  const chain = mapper.deterministic.chainOf(view);
  const root = chain[0].view;
  if (root.classId === null) return null;
  const startLevel = root.firstLevel - 1;
  const source: TimelineSource = {
    map: mapper.seedMap(), view, startLevel,
    start: { classId: root.classId, mountId: root.mount?.id ?? null, bondLevel: root.mountLevel },
    startBoosters: {}, levels: [], recordedLevel: startLevel, doubledLevels: [],
  };
  let pending: PlannedEvent | null = null;
  let pendingCount = 0;

  for (const { view: link, lastIndex } of chain) {
    const { section } = link;
    if (section.exam && section.exam.classId !== null) {
      pending = section.exam.reclass ? { kind: 'reclass', classId: section.exam.classId } : {
        kind: 'exam', classId: section.exam.classId, chance: section.exam.chance, passed: section.exam.passed, keepClass: section.exam.keepClass === true,
      };
      pendingCount++;
    }
    const before = section.boosters?.find((use) => use.rowId === null)?.counts;
    if (before) {
      const previous = source.levels.at(-1);
      if (previous) {
        previous.boosters = sumBoosters(previous.boosters, before);
        previous.branchBoosters = sumBoosters(previous.branchBoosters, before);
      } else {
        source.startBoosters = sumBoosters(source.startBoosters, before);
      }
    }
    for (let rowIndex = 0; rowIndex <= lastIndex; rowIndex++) {
      const row = section.rows[rowIndex];
      const level = mapper.levelOf(link, rowIndex);
      let event: PlannedEvent | null = null;
      if (row.exam && row.exam.classId !== null) {
        event = { kind: 'exam', classId: row.exam.classId, chance: row.exam.chance, passed: row.exam.passed, keepClass: row.exam.keepClass === true };
        pendingCount++;
      } else if (row.reclassTo !== undefined) {
        event = { kind: 'reclass', classId: row.reclassTo };
        pendingCount++;
      }
      if (pendingCount > 1) source.doubledLevels.push(level);
      const mount = mapper.rowMount(link, rowIndex);
      source.levels.push({
        level, view: link, rowIndex, row, event: event ?? pending,
        classId: mapper.rowClassId(link, rowIndex)!, mountId: mount.mount?.id ?? null, bondLevel: mount.level,
        boosters: section.boosters?.find((use) => use.rowId === row.id)?.counts ?? {}, branchBoosters: {},
      });
      pending = null;
      pendingCount = 0;
      if (!row.predicted) source.recordedLevel = level;
    }
  }
  return source;
}

export interface OptimizerSettings {
  /** Levels up to this one are kept as they are. */
  lockedLevel: number;
  route: CampaignRoute;
  part3Level: number | null;
  /** In RNG_STAT_ORDER indexes. */
  targets: number[];
  maxExams: number;
  maxFailures: number;
  maxChance: number;
  suggestClass: (unitClass: UnitClass) => boolean;
  enabledMounts: ReadonlyMap<number, number>;
  beamWidths: number[];
}

/** The locked levels replayed under the chosen Part 3 level, and the state after them. */
export interface LockedLevels {
  stats: number[];
  owned: Set<number>;
  slot: number;
  previousExamFailed: boolean;
  marks: GrowthRates[];
  notices: string[];
}

export function replayLocked(
  mapper: SeedMapperPageComponent, context: OptimizerContext, source: TimelineSource, settings: Pick<OptimizerSettings, 'lockedLevel' | 'part3Level' | 'route'>,
): LockedLevels {
  const { lockedLevel, part3Level, route } = settings;
  const samePart3 = part3Level === mapper.deterministic.settings().part3Level;
  const startBoost = boosterStats(source.startBoosters);
  const stats = toGrowth(Object.fromEntries(STAT_KEYS.map((stat) => {
    const entered = source.map.startStats[stat];
    if (entered === null) throw new OptimizerInputError('Enter every starting stat first.');
    return [stat, cap(entered - context.startingBonus[stat] + startBoost[stat])];
  })));
  const owned = new Set<number>([...context.startingClassIds, source.start.classId]);
  const marks: GrowthRates[] = [];
  const notices: string[] = [];
  const ownMount = SIGNATURE_MOUNTS[characterKey(context.unitName)]?.mount ?? null;
  let slot = 0;
  let previousExamFailed = false;
  let earlier: SourceLevel | null = null;

  for (const entry of source.levels) {
    if (entry.level > lockedLevel) break;
    const { level, event, row } = entry;
    if (source.doubledLevels.includes(level)) {
      throw new OptimizerInputError(`Lv ${level} has two exams or reclasses before it, which a copied timeline cannot hold. Choose a current level below it, or another timeline.`);
    }
    previousExamFailed = false;
    if (event?.kind === 'exam') {
      const unitClass = classById(context, event.classId);
      const seed = mapper.deterministic.seedAt(slot);
      if (seed !== null && simulateExam(seed, event.chance).passed !== event.passed) {
        throw new OptimizerInputError(`The ${unitClass.name} exam before Lv ${level} does not match the seed. Correct it before optimizing.`);
      }
      if (event.passed) {
        const gate = examUnlockLevel(unitClass, context.unitName, part3Level);
        if (gate === null || level < gate) {
          throw new OptimizerInputError(`The ${unitClass.name} exam before Lv ${level} needs Part 3. Set Part 3 to begin at Lv ${level} or earlier.`);
        }
        const branchBoost = boosterStats(earlier?.branchBoosters ?? {});
        for (const stat of STAT_KEYS) {
          const floor = canReceiveClassFloor(context.unitName, unitClass.name) ? unitClass.classFloorStats[stat] : 0;
          if (branchBoost[stat] > 0 && floor > stats[stat] - branchBoost[stat]) {
            throw new OptimizerInputError(`Stat boosters used right after the ${unitClass.name} exam before Lv ${level} cannot be copied in the same order. Move them to a level-up.`);
          }
          stats[stat] = Math.max(stats[stat], Math.min(MAX_BASE_STATS[stat], floor));
        }
        owned.add(event.classId);
      } else {
        previousExamFailed = true;
      }
      slot++;
    }

    const mount = entry.mountId === null ? null : context.mounts.find((candidate) => candidate.id === entry.mountId) ?? null;
    if (mount && !isMountUnlocked(mountAccess(mount, ownMount), route, part3Level, level)) {
      notices.push(`Lv ${level} used ${mount.name}, which is not available yet on this route.`);
    }

    const growth = mapper.rowGrowth(entry.view, entry.rowIndex)!;
    const room = toGrowth(Object.fromEntries(STAT_KEYS.map((stat) => [stat, Math.max(0, MAX_BASE_STATS[stat] - stats[stat])])));
    const seed = mapper.deterministic.seedAt(slot);
    const result = seed === null ? null
      : simulateLevelUp(seed, growth, room, partMinimum(part3Level !== null && level >= part3Level ? 3 : 1));
    const shown = result && row.predicted ? predictedMarks(result, growth) : row.marks;
    const gains = toGrowth(Object.fromEntries(STAT_KEYS.map((stat) =>
      [stat, Math.min(room[stat], shown[stat] > 0 ? shown[stat] : growth[stat] >= 100 ? 1 : 0)])));
    if (result && !row.predicted && STAT_KEYS.some((stat) => (result.finalGains[stat] > 0) !== (gains[stat] > 0))) {
      throw new OptimizerInputError(samePart3
        ? `The growth recorded at Lv ${level} does not match the seed. Correct it before optimizing.`
        : `The growth recorded at Lv ${level} does not fit ${part3Level === null ? 'a plan without Part 3' : `Part 3 beginning at Lv ${part3Level}`}.`);
    }
    const boost = boosterStats(entry.boosters);
    for (const stat of STAT_KEYS) stats[stat] = cap(stats[stat] + gains[stat] + boost[stat]);
    marks.push({ ...shown });
    slot++;
    earlier = entry;
  }
  return { stats: toStatArray(stats), owned, slot, previousExamFailed, marks, notices: summarizeNotices(notices) };
}

function summarizeNotices(notices: string[]): string[] {
  return notices.length > 2 ? [notices[0], `${notices.length - 1} more locked levels used a mount that is not available yet on this route.`] : notices;
}

export interface PreparedOptimization {
  source: TimelineSource;
  settings: OptimizerSettings;
  locked: LockedLevels;
  catalog: OptimizerCatalog;
  request: OptimizerRequest;
  /** Why the player's own plan could not be included, if it could not. */
  currentPlanProblem: string | null;
}

export function prepareOptimization(
  mapper: SeedMapperPageComponent, context: OptimizerContext, source: TimelineSource, settings: OptimizerSettings,
): PreparedOptimization {
  const { lockedLevel, part3Level } = settings;
  if (!Number.isInteger(lockedLevel) || lockedLevel < source.recordedLevel || lockedLevel >= MAX_LEVEL) {
    throw new OptimizerInputError(`Current level must be from ${source.recordedLevel} to ${MAX_LEVEL - 1}.`);
  }
  if (part3Level !== null && (!Number.isInteger(part3Level) || part3Level < 1 || part3Level > MAX_LEVEL)) {
    throw new OptimizerInputError(`Part 3 must begin from Lv 1 to ${MAX_LEVEL}, or be left blank.`);
  }
  if (!settings.targets.length) throw new OptimizerInputError('Choose at least one stat.');
  const locked = replayLocked(mapper, context, source, settings);
  const seed = mapper.deterministic.seedAt(locked.slot);
  if (seed === null) throw new OptimizerInputError('The seed is not known at this level. Choose a later current level.');

  const last = source.levels.filter((entry) => entry.level <= lockedLevel).at(-1);
  const start: ProfileRef = last ?? source.start;
  const future = source.levels.filter((entry) => entry.level > lockedLevel);
  const catalog = buildCatalog({
    unit: context.unit, unitName: context.unitName, classes: context.usableClasses, suggestClass: settings.suggestClass,
    mounts: context.mounts, mountTypeOf: context.mountTypeOf, enabledMounts: settings.enabledMounts, part3Level,
    planned: [start, ...future],
    plannedClassIds: future.flatMap((entry) => entry.event ? [entry.event.classId] : []),
  });

  const startProfile = catalog.profileIndex(start);
  if (startProfile < 0) throw new OptimizerInputError('The class at the current level cannot be used by this character.');

  const doubled = source.doubledLevels.find((level) => level > lockedLevel);
  const unusable = future.some((entry) => catalog.profileIndex(entry) < 0 || (entry.event && catalog.classIndex(entry.event.classId) < 0));
  const currentPlanProblem = doubled !== undefined ? `it has two exams or reclasses before Lv ${doubled}`
    : unusable ? 'it uses a class this character cannot use'
    : future.at(-1)?.level === MAX_LEVEL ? null : `it does not reach Lv ${MAX_LEVEL}`;
  const currentPlan = currentPlanProblem ? null : future.map((entry): PlanAction => ({
    event: toAction(entry.event, catalog), profile: catalog.profileIndex(entry),
  }));
  return {
    source, settings, locked, catalog, currentPlanProblem,
    request: {
      seed, startLevel: lockedLevel, endLevel: MAX_LEVEL, stats: locked.stats,
      owned: [...locked.owned].map((id) => catalog.classIndex(id)).filter((index) => index >= 0),
      startProfile, previousExamFailed: locked.previousExamFailed,
      classes: catalog.classes, profiles: catalog.profiles,
      boosters: future.filter((entry) => hasBoosters(entry.boosters))
        .map((entry) => ({ level: entry.level, stats: toStatArray(boosterStats(entry.boosters)) })),
      targets: settings.targets, route: settings.route, part3Level,
      maxExams: settings.maxExams, maxFailures: Math.min(settings.maxFailures, settings.maxExams), maxChance: settings.maxChance,
      currentPlan, beamWidths: settings.beamWidths,
    },
  };
}

function toAction(event: PlannedEvent | null, catalog: OptimizerCatalog): ClassAction {
  if (!event) return { kind: 'stay' };
  const classIndex = catalog.classIndex(event.classId);
  return event.kind === 'reclass' ? { kind: 'reclass', classIndex }
    : { kind: 'exam', classIndex, chance: event.chance, passed: event.passed, keepClass: event.keepClass };
}

/** The map with only this timeline: the locked levels, then the plan, as one section with no branches. */
export function planSnapshot(snapshot: SeedMapSnapshot, prepared: PreparedOptimization, steps: readonly PlanStep[]): SeedMapSnapshot {
  const { source, settings, locked, catalog, request } = prepared;
  const root = snapshot.sections[0];
  const leaf = snapshot.sections[source.map.sections.findIndex((section) => section.id === source.view.section.id)];
  const rng: DeterministicSettings = { ...(snapshot.rng ?? DEFAULT_SETTINGS), part3Level: settings.part3Level };
  const kept = source.levels.filter((entry) => entry.level <= settings.lockedLevel);
  const rows: { marks: GrowthRates; predicted: boolean; event: PlannedEvent | null; mountId: number | null; bondLevel: number | null }[] = [
    ...kept.map((entry, index) => ({
      marks: locked.marks[index], predicted: entry.row.predicted === true, event: entry.event, mountId: entry.mountId, bondLevel: entry.bondLevel,
    })),
    ...steps.map((step) => {
      const { mountId, bondLevel } = request.profiles[step.profile];
      const marks = step.gains.map((gain, stat) => step.rates[stat] >= 100 && gain === 1 ? 0 : gain);
      return { marks: fromStatArray(marks), predicted: true, event: fromAction(step.event, catalog), mountId, bondLevel };
    }),
  ];

  let carried = { mountId: root.mountId, mountLevel: root.mountLevel };
  const mountChanges: { rowIndex: number; mountId: number | null; mountLevel: number }[] = [];
  rows.forEach((row, rowIndex) => {
    if (row.mountId === null) return;
    const mountLevel = row.bondLevel ?? DEFAULT_MOUNT_BOND_LEVEL;
    if (carried.mountId === row.mountId && carried.mountLevel === mountLevel) return;
    carried = { mountId: row.mountId, mountLevel };
    mountChanges.push({ rowIndex, ...carried });
  });
  const boosters = [
    { row: null, counts: source.startBoosters },
    ...source.levels.map((entry, index) => ({ row: index, counts: entry.boosters })),
  ].filter((use) => hasBoosters(use.counts)).map((use) => ({ row: use.row, counts: usedBoosters(use.counts) }));

  return {
    ...snapshot,
    rng,
    sections: [{
      exam: null, classId: source.start.classId, mountId: root.mountId, mountLevel: root.mountLevel,
      abilities: leaf.abilities, equipment: leaf.equipment, battalionId: leaf.battalionId, weapon: leaf.weapon,
      rows: rows.map((row) => row.marks),
      predictedRows: rows.flatMap((row, rowIndex) => row.predicted ? [rowIndex] : []),
      reclasses: rows.flatMap((row, rowIndex) => row.event?.kind === 'reclass' ? [{ rowIndex, classId: row.event.classId }] : []),
      exams: rows.flatMap((row, rowIndex) => row.event?.kind === 'exam' ? [{
        rowIndex, classId: row.event.classId, chance: row.event.chance, passed: row.event.passed,
        ...(row.event.keepClass ? { keepClass: true } : {}),
      }] : []),
      ...(mountChanges.length ? { mountChanges } : {}),
      ...(boosters.length ? { boosters } : {}),
      comparators: [],
    }],
  };
}

function fromAction(event: ClassAction, catalog: OptimizerCatalog): PlannedEvent | null {
  if (event.kind === 'stay') return null;
  const classId = catalog.classes[event.classIndex].id;
  return event.kind === 'reclass' ? { kind: 'reclass', classId }
    : { kind: 'exam', classId, chance: event.chance, passed: event.passed, keepClass: event.keepClass };
}

function classById(context: OptimizerContext, classId: number): UnitClass {
  const found = context.usableClasses.find((unitClass) => unitClass.id === classId);
  if (!found) throw new OptimizerInputError('This timeline uses a class the character cannot use. Correct it before optimizing.');
  return found;
}

function usedBoosters(counts: BoosterCounts): BoosterCounts {
  return Object.fromEntries(STAT_BOOSTERS.flatMap(({ key }) => (counts[key] ?? 0) > 0 ? [[key, counts[key]]] : []));
}

function hasBoosters(counts: BoosterCounts): boolean {
  return Object.keys(usedBoosters(counts)).length > 0;
}

function cap(value: number): number {
  return Math.max(0, Math.min(99, value));
}
