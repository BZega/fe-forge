// Type-only, so the seed-search worker bundles this engine without the game data.
import type { GrowthRates, StatKey } from './growth.models';

/**
 * Deterministic growth engine for the experimental Growth Mapper.
 *
 * The PRNG, persistent-seed advancement, internal stat order, exam roll, reroll sequence and weighted
 * fallback reproduce publicly observable simulator results (see the README's Experimental Growth Mapper
 * section). They have not been verified against the game executable. Behaviour that published research
 * describes but that has not been independently validated is isolated in {@link DeterministicRules}.
 */

/** The order the game rolls stats in. It differs from FE Forge's display order, so always map by key. */
export const RNG_STAT_ORDER: readonly StatKey[] = ['hp', 'str', 'mag', 'dex', 'spd', 'lck', 'def', 'res', 'cha'];

/** Rolls are integers in [0, ROLL_RANGE); a percentage p succeeds when roll < p * PERCENT_SCALE. */
export const ROLL_RANGE = 1_000_000;
export const PERCENT_SCALE = 10_000;
const UINT32 = 0x1_0000_0000;

function noStats(): GrowthRates {
  return { hp: 0, str: 0, mag: 0, spd: 0, dex: 0, def: 0, res: 0, lck: 0, cha: 0 };
}

export interface DeterministicRules {
  /** Total growth attempts, including the first, before the last one is kept. */
  maxAttempts: number;
  /** Experimental: a stat with no room left under its cap does not consume a roll. */
  skipRollWhenCapped: boolean;
  /** Experimental: a stat with 0% (or negative) effective growth does not consume a roll. */
  skipRollWhenZero: boolean;
  /** Experimental: a growth that is an exact multiple of 100% (only guaranteed points) does not consume a roll. */
  skipRollWhenNoRemainder: boolean;
  /** Experimental: with a minimum of zero, an attempt where nothing increased is still rerolled. */
  rerollEmptyAtZeroMinimum: boolean;
}

/** Defaults follow published research; the flagged items are unverified against gameplay. */
export const EXPERIMENTAL_RULES: Readonly<DeterministicRules> = {
  maxAttempts: 4,
  skipRollWhenCapped: true,
  skipRollWhenZero: true,
  skipRollWhenNoRemainder: true,
  rerollEmptyAtZeroMinimum: true,
};

/** Distinct stats a level-up must raise: two in Parts 1 and 2, none from Part 3 on. */
export const PART_MINIMUMS: Readonly<Record<number, number>> = { 1: 2, 2: 2, 3: 0 };

export function partMinimum(part: number): number {
  return part >= 3 ? PART_MINIMUMS[3] : PART_MINIMUMS[Math.max(1, part)];
}

/** Xorshift128 seeded the way the game seeds it. Returns 31-bit outputs; the internal state stays 32-bit. */
export function createGrowthRng(seed: number): () => number {
  const state = new Uint32Array(4);
  let value = seed >>> 0;
  for (let i = 0; i < 4; i++) {
    value = (Math.imul(value ^ (value >>> 30), 1812433253) + i) >>> 0;
    state[i] = value;
  }
  return () => {
    const t = (state[0] ^ (state[0] << 11)) >>> 0;
    const next = (state[3] ^ (state[3] >>> 19) ^ t ^ (t >>> 8)) >>> 0;
    state[0] = state[1];
    state[1] = state[2];
    state[2] = state[3];
    state[3] = next;
    return next & 0x7fffffff;
  };
}

/** A level-up or exam advances the persistent seed exactly once: to the first output of a fresh PRNG. */
export function advanceSeed(seed: number): number {
  return createGrowthRng(seed)();
}

export function advanceSeedBy(seed: number, events: number): number {
  let current = seed >>> 0;
  for (let i = 0; i < events; i++) current = advanceSeed(current);
  return current;
}

export function rollPercent(roll: number): number {
  return roll / PERCENT_SCALE;
}

/** Whether a percentage check passes; equality fails. Integer comparison avoids floating-point drift. */
export function passesRoll(roll: number, percent: number): boolean {
  return roll < Math.round(percent * PERCENT_SCALE);
}

export function formatSeed(seed: number): string {
  return `0x${(seed >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/** Parses a decimal or hexadecimal (0x-prefixed, or containing A–F) unsigned 32-bit seed. */
export function parseSeed(text: string): number | null {
  const value = text.trim().replace(/_/g, '');
  let parsed: number;
  if (/^0x[0-9a-f]{1,8}$/i.test(value)) parsed = parseInt(value.slice(2), 16);
  else if (/^\d+$/.test(value)) parsed = Number(value);
  else if (/^[0-9a-f]{1,8}$/i.test(value)) parsed = parseInt(value, 16);
  else return null;
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed < UINT32 ? parsed : null;
}

export interface GrowthAttempt {
  /** Raw rolls (0–999,999) for the stats that consumed one, keyed by stat. */
  rolls: Partial<Record<StatKey, number>>;
  gains: GrowthRates;
  distinctStatCount: number;
  accepted: boolean;
}

export interface DeterministicGrowthResult {
  seedBefore: number;
  seedAfter: number;
  /** Effective growth rates used, clamped at zero. */
  effectiveGrowthRates: GrowthRates;
  /** Distinct increases required after accounting for eligible, uncapped stats. */
  minimum: number;
  attempts: GrowthAttempt[];
  acceptedAttemptIndex: number;
  naturalGains: GrowthRates;
  guaranteedGains: GrowthRates;
  finalGains: GrowthRates;
  /** Stats added by the weighted fallback, in selection order. */
  guaranteedStats: StatKey[];
  rerollCount: number;
  /** The second PRNG output, which an exam at this point would use. */
  examRoll: number;
}

/**
 * Simulates one level-up. `rates` are effective growth percentages; `room` is how far each stat may still
 * rise before its cap. `minimum` is the number of distinct stats the level-up must raise.
 */
export function simulateLevelUp(
  seed: number,
  rates: Readonly<GrowthRates>,
  room: Readonly<GrowthRates>,
  minimum: number,
  rules: Readonly<DeterministicRules> = EXPERIMENTAL_RULES,
): DeterministicGrowthResult {
  const rng = createGrowthRng(seed);
  const effective = noStats();
  const eligible = new Set<StatKey>();
  for (const stat of RNG_STAT_ORDER) {
    effective[stat] = Math.max(0, rates[stat]);
    if (effective[stat] > 0 && room[stat] > 0) eligible.add(stat);
  }
  const required = Math.min(Math.max(0, minimum), eligible.size);
  const attemptThreshold = required > 0 ? required : rules.rerollEmptyAtZeroMinimum && eligible.size > 0 ? 1 : 0;

  const attempts: GrowthAttempt[] = [];
  let acceptedIndex = -1;
  for (let index = 0; index < Math.max(1, rules.maxAttempts); index++) {
    const attempt = rollAttempt(rng, effective, room, rules);
    attempts.push(attempt);
    if (attempt.distinctStatCount >= attemptThreshold) {
      acceptedIndex = index;
      break;
    }
  }
  if (acceptedIndex < 0) acceptedIndex = attempts.length - 1;
  const accepted = attempts[acceptedIndex];
  accepted.accepted = true;

  const guaranteedGains = noStats();
  const guaranteedStats: StatKey[] = [];
  let distinct = accepted.distinctStatCount;
  let candidates = RNG_STAT_ORDER.filter((stat) => accepted.gains[stat] === 0 && eligible.has(stat));
  while (distinct < required && candidates.length > 0) {
    const weights = candidates.map((stat) => Math.round(effective[stat] * 100));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total <= 0) break;
    let selection = rng() % total;
    let picked = candidates.length - 1;
    for (let i = 0; i < candidates.length; i++) {
      if (selection < weights[i]) {
        picked = i;
        break;
      }
      selection -= weights[i];
    }
    const stat = candidates[picked];
    guaranteedGains[stat] = 1;
    guaranteedStats.push(stat);
    candidates = candidates.filter((candidate) => candidate !== stat);
    distinct++;
  }

  const finalGains = noStats();
  for (const stat of RNG_STAT_ORDER) finalGains[stat] = accepted.gains[stat] + guaranteedGains[stat];
  const exam = createGrowthRng(seed);
  const seedAfter = exam();
  return {
    seedBefore: seed >>> 0,
    seedAfter,
    effectiveGrowthRates: effective,
    minimum: required,
    attempts,
    acceptedAttemptIndex: acceptedIndex,
    naturalGains: { ...accepted.gains },
    guaranteedGains,
    finalGains,
    guaranteedStats,
    rerollCount: acceptedIndex,
    examRoll: exam() % ROLL_RANGE,
  };
}

function rollAttempt(rng: () => number, rates: GrowthRates, room: Readonly<GrowthRates>, rules: Readonly<DeterministicRules>): GrowthAttempt {
  const rolls: Partial<Record<StatKey, number>> = {};
  const gains = noStats();
  let distinct = 0;
  for (const stat of RNG_STAT_ORDER) {
    const rate = rates[stat];
    const guaranteed = Math.floor(rate / 100);
    const remainder = rate - guaranteed * 100;
    let gain = guaranteed;
    if (consumesRoll(rate, remainder, room[stat], rules)) {
      const roll = rng() % ROLL_RANGE;
      rolls[stat] = roll;
      if (passesRoll(roll, remainder)) gain++;
    }
    gains[stat] = Math.max(0, Math.min(gain, room[stat]));
    if (gains[stat] > 0) distinct++;
  }
  return { rolls, gains, distinctStatCount: distinct, accepted: false };
}

/** Whether a stat draws a roll. The skip cases are experimental assumptions; see {@link DeterministicRules}. */
export function consumesRoll(rate: number, remainder: number, room: number, rules: Readonly<DeterministicRules>): boolean {
  if (room <= 0 && rules.skipRollWhenCapped) return false;
  if (rate <= 0) return !rules.skipRollWhenZero;
  if (remainder === 0) return !rules.skipRollWhenNoRemainder;
  return true;
}

export interface DeterministicExamResult {
  seedBefore: number;
  passed: boolean;
  roll: number;
  nextSeed: number;
}

/** An exam uses the second output of the PRNG and advances the seed once, whether it passes or fails. */
export function simulateExam(seed: number, passRate: number): DeterministicExamResult {
  const rng = createGrowthRng(seed);
  const nextSeed = rng();
  const roll = rng() % ROLL_RANGE;
  return { seedBefore: seed >>> 0, passed: passesRoll(roll, passRate), roll, nextSeed };
}
