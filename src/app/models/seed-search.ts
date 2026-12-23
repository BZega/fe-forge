import type { GrowthRates, StatKey } from './growth.models';
import { advanceSeed, consumesRoll, DeterministicRules, EXPERIMENTAL_RULES, PERCENT_SCALE, RNG_STAT_ORDER, ROLL_RANGE } from './deterministic-growth';

/**
 * Seed reconstruction. A candidate seed is the persistent seed at the first observation; each later
 * observation sits a known number of events (`offset`) after it. Every candidate is simulated with the same
 * rules as {@link simulateLevelUp}, including rerolls and the weighted fallback, and rejected at the first
 * observation it contradicts. The hot loop inlines Xorshift128 and allocates nothing per candidate.
 */

/** An observed level-up. `known` holds the stats seen to rise (true) or not (false); omitted stats are unknown. */
export interface LevelObservation {
  kind: 'level';
  offset: number;
  rates: GrowthRates;
  room: GrowthRates;
  minimum: number;
  known: Partial<Record<StatKey, boolean>>;
}

/** An observed exam result. */
export interface ExamObservation {
  kind: 'exam';
  offset: number;
  chance: number;
  passed: boolean;
}

export type SeedObservation = LevelObservation | ExamObservation;

export interface SeedSearchSpec {
  observations: SeedObservation[];
  rules?: DeterministicRules;
}

/** Seeds after any event are 31-bit outputs; only a never-advanced seed could use the full 32 bits. */
export const SEED_SPACE_31 = 0x8000_0000;

const STATS = RNG_STAT_ORDER.length;

/** Plain-number form of a search spec, safe to post to a worker and quick to evaluate. */
export interface CompiledSearch {
  kinds: number[];
  offsets: number[];
  /** Per level observation, STATS entries each. */
  guaranteed: number[];
  thresholds: number[];
  consumes: number[];
  room: number[];
  weights: number[];
  eligibleMask: number[];
  required: number[];
  attemptThreshold: number[];
  knownMask: number[];
  upMask: number[];
  /** Per exam observation. */
  examThreshold: number[];
  examPassed: number[];
  maxAttempts: number;
}

export function compileSearch(spec: SeedSearchSpec): CompiledSearch {
  const rules = spec.rules ?? EXPERIMENTAL_RULES;
  const observations = [...spec.observations].sort((first, second) => first.offset - second.offset);
  const compiled: CompiledSearch = {
    kinds: [], offsets: [], guaranteed: [], thresholds: [], consumes: [], room: [], weights: [], eligibleMask: [],
    required: [], attemptThreshold: [], knownMask: [], upMask: [], examThreshold: [], examPassed: [],
    maxAttempts: Math.max(1, rules.maxAttempts),
  };
  for (const observation of observations) {
    compiled.offsets.push(observation.offset);
    if (observation.kind === 'exam') {
      compiled.kinds.push(1);
      compiled.examThreshold.push(Math.round(observation.chance * PERCENT_SCALE));
      compiled.examPassed.push(observation.passed ? 1 : 0);
      // Keep per-observation arrays aligned so index i addresses observation i.
      pushLevel(compiled, null, rules);
      continue;
    }
    compiled.kinds.push(0);
    compiled.examThreshold.push(0);
    compiled.examPassed.push(0);
    pushLevel(compiled, observation, rules);
  }
  return compiled;
}

function pushLevel(compiled: CompiledSearch, observation: LevelObservation | null, rules: DeterministicRules): void {
  let eligible = 0;
  let known = 0;
  let up = 0;
  RNG_STAT_ORDER.forEach((stat, index) => {
    const rate = observation ? Math.max(0, observation.rates[stat]) : 0;
    const room = observation ? observation.room[stat] : 0;
    const guaranteed = Math.floor(rate / 100);
    const remainder = rate - guaranteed * 100;
    compiled.guaranteed.push(guaranteed);
    compiled.thresholds.push(Math.round(remainder * PERCENT_SCALE));
    compiled.consumes.push(consumesRoll(rate, remainder, room, rules) ? 1 : 0);
    compiled.room.push(room);
    compiled.weights.push(Math.round(rate * 100));
    if (rate > 0 && room > 0) eligible |= 1 << index;
    const seen = observation?.known[stat];
    if (seen !== undefined) {
      known |= 1 << index;
      if (seen) up |= 1 << index;
    }
  });
  const eligibleCount = popCount(eligible);
  const required = observation ? Math.min(Math.max(0, observation.minimum), eligibleCount) : 0;
  compiled.eligibleMask.push(eligible);
  compiled.required.push(required);
  compiled.attemptThreshold.push(required > 0 ? required : rules.rerollEmptyAtZeroMinimum && eligibleCount > 0 ? 1 : 0);
  compiled.knownMask.push(known);
  compiled.upMask.push(up);
}

function popCount(mask: number): number {
  let count = 0;
  for (let value = mask; value; value &= value - 1) count++;
  return count;
}

// The functions below inline Xorshift128 on local variables (closures or shared state would slow V8 down).

/** Bit mask (in RNG stat order) of the stats a level-up raises, mirroring simulateLevelUp. */
function levelMask(compiled: CompiledSearch, index: number, seed: number): number {
  let value = seed >>> 0;
  value = Math.imul(value ^ (value >>> 30), 1812433253) >>> 0;
  let s0 = value;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 1) >>> 0;
  let s1 = value;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 2) >>> 0;
  let s2 = value;
  let s3 = (Math.imul(value ^ (value >>> 30), 1812433253) + 3) >>> 0;
  const { guaranteed, consumes, thresholds, room, weights } = compiled;
  const base = index * STATS;
  const threshold = compiled.attemptThreshold[index];
  let mask = 0;
  let distinct = 0;
  for (let attempt = 0; attempt < compiled.maxAttempts; attempt++) {
    mask = 0;
    distinct = 0;
    for (let stat = 0; stat < STATS; stat++) {
      const at = base + stat;
      let gain = guaranteed[at];
      if (consumes[at]) {
        const t = (s0 ^ (s0 << 11)) >>> 0;
        const next = (s3 ^ (s3 >>> 19) ^ t ^ (t >>> 8)) >>> 0;
        s0 = s1;
        s1 = s2;
        s2 = s3;
        s3 = next;
        if ((next & 0x7fffffff) % ROLL_RANGE < thresholds[at]) gain++;
      }
      if (gain > room[at]) gain = room[at];
      if (gain > 0) {
        mask |= 1 << stat;
        distinct++;
      }
    }
    if (distinct >= threshold) break;
  }
  const required = compiled.required[index];
  let candidates = compiled.eligibleMask[index] & ~mask;
  while (distinct < required && candidates) {
    let total = 0;
    for (let stat = 0; stat < STATS; stat++) if (candidates & (1 << stat)) total += weights[base + stat];
    if (total <= 0) break;
    const t = (s0 ^ (s0 << 11)) >>> 0;
    const next = (s3 ^ (s3 >>> 19) ^ t ^ (t >>> 8)) >>> 0;
    s0 = s1;
    s1 = s2;
    s2 = s3;
    s3 = next;
    let selection = (next & 0x7fffffff) % total;
    for (let stat = 0; stat < STATS; stat++) {
      if (!(candidates & (1 << stat))) continue;
      const weight = weights[base + stat];
      if (selection < weight) {
        mask |= 1 << stat;
        candidates &= ~(1 << stat);
        break;
      }
      selection -= weight;
    }
    distinct++;
  }
  return mask;
}

/** First PRNG output of a fresh state: the next persistent seed. */
function advance(seed: number): number {
  let value = seed >>> 0;
  value = Math.imul(value ^ (value >>> 30), 1812433253) >>> 0;
  const s0 = value;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 1) >>> 0;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 2) >>> 0;
  const s3 = (Math.imul(value ^ (value >>> 30), 1812433253) + 3) >>> 0;
  const t = (s0 ^ (s0 << 11)) >>> 0;
  return ((s3 ^ (s3 >>> 19) ^ t ^ (t >>> 8)) >>> 0) & 0x7fffffff;
}

/** Second PRNG output of a fresh state: the exam roll. */
function examRoll(seed: number): number {
  let value = seed >>> 0;
  value = Math.imul(value ^ (value >>> 30), 1812433253) >>> 0;
  const s0 = value;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 1) >>> 0;
  const s1 = value;
  value = (Math.imul(value ^ (value >>> 30), 1812433253) + 2) >>> 0;
  const s3 = (Math.imul(value ^ (value >>> 30), 1812433253) + 3) >>> 0;
  const t0 = (s0 ^ (s0 << 11)) >>> 0;
  const first = (s3 ^ (s3 >>> 19) ^ t0 ^ (t0 >>> 8)) >>> 0;
  const t1 = (s1 ^ (s1 << 11)) >>> 0;
  return (((first ^ (first >>> 19) ^ t1 ^ (t1 >>> 8)) >>> 0) & 0x7fffffff) % ROLL_RANGE;
}

/** Whether every observation is consistent with this candidate seed. */
export function matchesSeed(compiled: CompiledSearch, seed: number): boolean {
  let current = seed >>> 0;
  let offset = 0;
  for (let index = 0; index < compiled.kinds.length; index++) {
    while (offset < compiled.offsets[index]) {
      current = advance(current);
      offset++;
    }
    if (compiled.kinds[index] === 1) {
      if ((examRoll(current) < compiled.examThreshold[index] ? 1 : 0) !== compiled.examPassed[index]) return false;
    } else if ((levelMask(compiled, index, current) & compiled.knownMask[index]) !== compiled.upMask[index]) {
      return false;
    }
  }
  return true;
}

/** The first seed in [start, end) consistent with every observation, or -1. */
export function findMatch(compiled: CompiledSearch, start: number, end: number): number {
  for (let seed = start; seed < end; seed++) {
    if (matchesSeed(compiled, seed)) return seed;
  }
  return -1;
}

/**
 * Groups candidates by the seed they advance to. Candidates in one group satisfy the same observations and
 * share every later seed, so they predict identically from the next event on.
 */
export function equivalentCandidates(candidates: readonly number[]): number[][] {
  const groups = new Map<number, number[]>();
  for (const seed of candidates) {
    const next = advanceSeed(seed);
    groups.set(next, [...(groups.get(next) ?? []), seed]);
  }
  return [...groups.values()];
}
