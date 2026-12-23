import {
  advanceSeed, advanceSeedBy, consumesRoll, createGrowthRng, EXPERIMENTAL_RULES, formatSeed, parseSeed, partMinimum,
  passesRoll, RNG_STAT_ORDER, ROLL_RANGE, rollPercent, simulateExam, simulateLevelUp,
} from './deterministic-growth';
import { GrowthRates, StatKey, toGrowth } from './growth.models';

/** Builds a GrowthRates from values listed in internal RNG order. */
const inRngOrder = (values: readonly number[]): GrowthRates =>
  toGrowth(Object.fromEntries(RNG_STAT_ORDER.map((stat, index) => [stat, values[index]])));
const roomy = toGrowth(Object.fromEntries(RNG_STAT_ORDER.map((stat) => [stat, 99])));
const initialRolls = (seed: number) => {
  const rng = createGrowthRng(seed);
  return RNG_STAT_ORDER.map(() => rollPercent(rng() % ROLL_RANGE));
};
const raised = (gains: GrowthRates) => RNG_STAT_ORDER.filter((stat) => gains[stat] > 0);
const REROLL_RATES = inRngOrder([30, 30, 45, 40, 40, 45, 20, 40, 30]);

describe('deterministic growth engine', () => {
  it('reproduces the seed 1 initial rolls, next seed and exam roll', () => {
    expect(initialRolls(0x00000001))
      .toEqual([21.2549, 69.314, 84.2591, 27.4842, 97.2751, 97.4661, 33.3803, 94.8281, 14.2575]);
    expect(advanceSeed(1)).toBe(0x07a45e45);
    expect(rollPercent(simulateExam(1, 50).roll)).toBe(69.314);
  });

  it('advances the persistent seed through the reference sequence', () => {
    const expected = [0x00000001, 0x07a45e45, 0x781c08a6, 0x77917c6e, 0x15782a84, 0x33f0dfd6, 0x3520903e, 0x3559746b, 0x1752fac7, 0x31ea7eb5];
    let seed = expected[0];
    for (const value of expected) {
      expect(formatSeed(seed)).toBe(formatSeed(value));
      seed = advanceSeed(seed);
    }
  });

  it('reproduces the second independent seed', () => {
    expect(advanceSeedBy(1616322081, 5)).toBe(1746490367);
    expect(initialRolls(1616322081))
      .toEqual([50.3693, 14.8401, 52.1344, 69.5617, 14.1082, 52.2248, 29.5081, 62.4916, 8.8661]);
  });

  it('keeps the full 32-bit state while masking outputs to 31 bits', () => {
    const rng = createGrowthRng(0xffffffff);
    for (let i = 0; i < 1000; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0x7fffffff);
    }
    expect(advanceSeed(0xffffffff)).not.toBe(advanceSeed(0x7fffffff));
  });

  it('rerolls an attempt below the minimum without keeping its gains', () => {
    const result = simulateLevelUp(0x4ac6dd2e, REROLL_RATES, roomy, 2);
    expect(result.attempts.length).toBe(2);
    expect(raised(result.attempts[0].gains)).toEqual(['mag']);
    expect(result.attempts[0].accepted).toBeFalse();
    expect(raised(result.attempts[1].gains)).toEqual(['hp', 'dex', 'lck', 'cha']);
    expect(result.acceptedAttemptIndex).toBe(1);
    expect(result.rerollCount).toBe(1);
    expect(raised(result.finalGains)).toEqual(['hp', 'dex', 'lck', 'cha']);
    expect(result.finalGains.mag).toBe(0);
    expect(rollPercent(result.attempts[1].rolls.str!)).toBe(52.0139);
    expect(rollPercent(result.examRoll)).toBe(94.5904);
    expect(simulateExam(0x4ac6dd2e, 55).passed).toBeFalse();
  });

  it('applies the weighted fallback without replacement after the last attempt', () => {
    const result = simulateLevelUp(0x00000001, REROLL_RATES, roomy, 9);
    expect(result.attempts.length).toBe(4);
    expect(result.rerollCount).toBe(3);
    expect(raised(result.naturalGains)).toEqual(['dex', 'spd', 'res']);
    expect(result.guaranteedStats).toEqual(['mag', 'def', 'hp', 'str', 'cha', 'lck']);
    expect(raised(result.finalGains)).toEqual([...RNG_STAT_ORDER]);
    expect(RNG_STAT_ORDER.every((stat) => result.finalGains[stat] === 1)).toBeTrue();
    expect(result.seedAfter).toBe(0x07a45e45);
  });

  it('lets different historical seeds converge on one current seed', () => {
    expect(advanceSeed(27785)).toBe(289367159);
    expect(advanceSeed(46078)).toBe(289367159);
  });

  it('advances the seed once for passed and failed exams and fails on an equal roll', () => {
    const seed = 0x4ac6dd2e;
    const roll = simulateExam(seed, 0).roll;
    expect(roll).toBe(945904);
    const failed = simulateExam(seed, 94.5904);
    const passed = simulateExam(seed, 94.5905);
    expect(failed.passed).toBeFalse();
    expect(passed.passed).toBeTrue();
    expect(failed.nextSeed).toBe(advanceSeed(seed));
    expect(passed.nextSeed).toBe(advanceSeed(seed));
    expect(simulateExam(seed, 0).passed).toBeFalse();
    expect(simulateExam(seed, 100).passed).toBeTrue();
    expect(passesRoll(0, 0)).toBeFalse();
    expect(passesRoll(ROLL_RANGE - 1, 100)).toBeTrue();
  });

  it('uses the exam roll from the initial stream, not a rerolled attempt', () => {
    const level = simulateLevelUp(0x4ac6dd2e, REROLL_RATES, roomy, 2);
    expect(level.examRoll).toBe(simulateExam(0x4ac6dd2e, 0).roll);
    expect(level.examRoll).not.toBe(level.attempts[level.acceptedAttemptIndex].rolls.str!);
  });

  it('changes outcomes with growth rates but never the next seed', () => {
    const seed = 0x15782a84;
    const low = simulateLevelUp(seed, inRngOrder([10, 10, 10, 10, 10, 10, 10, 10, 10]), roomy, 2);
    const high = simulateLevelUp(seed, inRngOrder([90, 90, 90, 90, 90, 90, 90, 90, 90]), roomy, 2);
    expect(low.seedAfter).toBe(high.seedAfter);
    expect(low.seedAfter).toBe(advanceSeed(seed));
  });

  it('guarantees whole hundreds and rolls the remainder for growths above 100%', () => {
    const rates = inRngOrder([120, 0, 0, 0, 0, 0, 0, 0, 0]);
    const result = simulateLevelUp(1, rates, roomy, 0);
    // Seed 1's HP roll is 21.2549%, which misses a 20% remainder.
    expect(result.finalGains.hp).toBe(1);
    const lucky = simulateLevelUp(1, inRngOrder([122, 0, 0, 0, 0, 0, 0, 0, 0]), roomy, 0);
    expect(lucky.finalGains.hp).toBe(2);
    expect(Object.keys(result.attempts[0].rolls)).toEqual(['hp']);
  });

  it('never raises a stat past its cap and treats capped and zero-growth stats as ineligible', () => {
    const room = { ...roomy, hp: 0, str: 1 };
    const result = simulateLevelUp(1, inRngOrder([100, 250, 50, 0, 0, 0, 0, 0, 0]), room, 2);
    expect(result.finalGains.hp).toBe(0);
    expect(result.finalGains.str).toBe(1);
    expect(result.attempts[0].rolls.hp).toBeUndefined();
    expect(result.finalGains.dex).toBe(0);
    expect(result.attempts[0].rolls.dex).toBeUndefined();
  });

  it('caps the minimum at the number of eligible stats when too few can rise', () => {
    const rates = inRngOrder([0, 0, 0, 0, 0, 0, 0, 30, 0]);
    const result = simulateLevelUp(1, rates, roomy, 2);
    expect(result.minimum).toBe(1);
    expect(raised(result.finalGains)).toEqual(['res']);
    const none = simulateLevelUp(1, toGrowth(null), roomy, 2);
    expect(none.minimum).toBe(0);
    expect(none.attempts.length).toBe(1);
    expect(raised(none.finalGains)).toEqual([]);
  });

  it('applies Part minimums and isolates the experimental zero-minimum reroll rule', () => {
    expect([1, 2, 3, 4].map(partMinimum)).toEqual([2, 2, 0, 0]);
    const rates = inRngOrder([5, 5, 5, 5, 5, 5, 5, 5, 5]);
    const rerolled = simulateLevelUp(1, rates, roomy, 0);
    const kept = simulateLevelUp(1, rates, roomy, 0, { ...EXPERIMENTAL_RULES, rerollEmptyAtZeroMinimum: false });
    expect(kept.attempts.length).toBe(1);
    expect(raised(kept.finalGains)).toEqual([]);
    expect(rerolled.attempts.length).toBeGreaterThan(1);
    expect(rerolled.guaranteedStats).toEqual([]);
  });

  it('keeps each roll-consumption assumption separately switchable', () => {
    const all = { ...EXPERIMENTAL_RULES, skipRollWhenCapped: false, skipRollWhenZero: false, skipRollWhenNoRemainder: false };
    expect(consumesRoll(40, 40, 0, EXPERIMENTAL_RULES)).toBeFalse();
    expect(consumesRoll(40, 40, 0, all)).toBeTrue();
    expect(consumesRoll(0, 0, 5, EXPERIMENTAL_RULES)).toBeFalse();
    expect(consumesRoll(0, 0, 5, all)).toBeTrue();
    expect(consumesRoll(100, 0, 5, EXPERIMENTAL_RULES)).toBeFalse();
    expect(consumesRoll(100, 0, 5, all)).toBeTrue();
    const rates = inRngOrder([0, 30, 30, 30, 30, 30, 30, 30, 30]);
    const skipped = simulateLevelUp(1, rates, roomy, 0);
    const consumed = simulateLevelUp(1, rates, roomy, 0, all);
    expect(skipped.attempts[0].rolls.str).toBe(212549);
    expect(consumed.attempts[0].rolls.hp).toBe(212549);
    expect(consumed.attempts[0].rolls.str).toBe(693140);
  });

  it('parses decimal and hexadecimal seeds and rejects invalid input', () => {
    expect(parseSeed('0x07A45E45')).toBe(0x07a45e45);
    expect(parseSeed('7a45e45')).toBe(0x07a45e45);
    expect(parseSeed('1616322081')).toBe(1616322081);
    expect(parseSeed('4294967295')).toBe(0xffffffff);
    for (const bad of ['', 'seed', '4294967296', '0x1FFFFFFFF', '-1']) expect(parseSeed(bad)).withContext(bad).toBeNull();
    expect(formatSeed(0x07a45e45)).toBe('0x07A45E45');
  });

  it('maps internal RNG order to stat keys rather than display indices', () => {
    const display: StatKey[] = ['hp', 'str', 'mag', 'spd', 'dex', 'def', 'res', 'lck', 'cha'];
    expect(RNG_STAT_ORDER).not.toEqual(display);
    expect([...RNG_STAT_ORDER].sort()).toEqual([...display].sort());
    const result = simulateLevelUp(1, inRngOrder([0, 0, 0, 30, 0, 0, 0, 0, 0]), roomy, 0);
    // Only DEX can roll here, so it takes the stream's first output (21.2549%) whatever its display position.
    expect(result.attempts[0].rolls.dex).toBe(212549);
    expect(result.finalGains.dex).toBe(1);
  });
});
