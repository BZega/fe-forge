import { advanceSeed, advanceSeedBy, EXPERIMENTAL_RULES, RNG_STAT_ORDER, simulateExam, simulateLevelUp } from './deterministic-growth';
import { GrowthRates, StatKey, toGrowth } from './growth.models';
import { CompiledSearch, compileSearch, equivalentCandidates, findMatch, LevelObservation, matchesSeed, SeedObservation } from './seed-search';
import { rangeSize, SeedRange, SeedSearchRunner } from '../seed-search/seed-search-runner';

/** Every match in [start, end). */
function matchesIn(compiled: CompiledSearch, start: number, end: number): number[] {
  const matches: number[] = [];
  for (let seed = findMatch(compiled, start, end); seed >= 0; seed = findMatch(compiled, seed + 1, end)) matches.push(seed);
  return matches;
}

const roomy = toGrowth(Object.fromEntries(RNG_STAT_ORDER.map((stat) => [stat, 99])));
const rates = (values: readonly number[]): GrowthRates =>
  toGrowth(Object.fromEntries(RNG_STAT_ORDER.map((stat, index) => [stat, values[index]])));
const BASE_RATES = rates([30, 30, 45, 40, 40, 45, 20, 40, 30]);

/** Records what a seed actually produced, as a fully known observation. */
function observe(seed: number, offset: number, growth = BASE_RATES, minimum = 2, room = roomy, unknown: StatKey[] = []): LevelObservation {
  const result = simulateLevelUp(seed, growth, room, minimum);
  const known: Partial<Record<StatKey, boolean>> = {};
  for (const stat of RNG_STAT_ORDER) if (!unknown.includes(stat)) known[stat] = result.finalGains[stat] > 0;
  return { kind: 'level', offset, rates: growth, room, minimum, known };
}

/** A deterministic pseudo-random sequence for property checks. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
}

describe('seed search', () => {
  it('agrees with the reference engine for varied rates, caps, minimums and rules', () => {
    const next = lcg(42);
    for (let trial = 0; trial < 300; trial++) {
      const growth = rates(RNG_STAT_ORDER.map(() => (next() % 6 === 0 ? 0 : next() % 160)));
      const room = toGrowth(Object.fromEntries(RNG_STAT_ORDER.map((stat) => [stat, next() % 5 === 0 ? 0 : 1 + (next() % 3)])));
      const minimum = next() % 4;
      const rules = { ...EXPERIMENTAL_RULES, skipRollWhenCapped: next() % 2 === 0, rerollEmptyAtZeroMinimum: next() % 2 === 0 };
      const target = next() & 0x7fffffff;
      const expected = simulateLevelUp(target, growth, room, minimum, rules);
      const known = Object.fromEntries(RNG_STAT_ORDER.map((stat) => [stat, expected.finalGains[stat] > 0]));
      const compiled = compileSearch({ observations: [{ kind: 'level', offset: 0, rates: growth, room, minimum, known }], rules });
      expect(matchesSeed(compiled, target)).withContext(`trial ${trial}`).toBeTrue();
      const other = next() & 0x7fffffff;
      const actual = simulateLevelUp(other, growth, room, minimum, rules);
      const same = RNG_STAT_ORDER.every((stat) => (actual.finalGains[stat] > 0) === known[stat]);
      expect(matchesSeed(compiled, other)).withContext(`trial ${trial} other`).toBe(same);
    }
  });

  it('reconstructs a unique seed from consecutive level-ups and an intervening exam', () => {
    const secret = 0x0012_3456;
    const examSeed = advanceSeedBy(secret, 2);
    const observations: SeedObservation[] = [
      observe(secret, 0),
      observe(advanceSeed(secret), 1, rates([60, 50, 10, 45, 55, 30, 40, 20, 35])),
      { kind: 'exam', offset: 2, chance: 60, passed: simulateExam(examSeed, 60).passed },
      observe(advanceSeedBy(secret, 3), 3),
      observe(advanceSeedBy(secret, 4), 4),
    ];
    const matches = matchesIn(compileSearch({ observations }), secret - 40_000, secret + 40_000);
    expect(matches).toEqual([secret]);
  });

  it('accounts for rerolls instead of treating the first rolls as the observed growth', () => {
    // 0x4AC6DD2E's first attempt only raises MAG; the observed level-up is the accepted second attempt.
    const observation = observe(0x4ac6dd2e, 0);
    expect(observation.known.mag).toBeFalse();
    expect(matchesSeed(compileSearch({ observations: [observation] }), 0x4ac6dd2e)).toBeTrue();
    const naive = { ...observation, minimum: 0, known: { ...observation.known, mag: true, hp: false } };
    expect(matchesSeed(compileSearch({ observations: [naive] }), 0x4ac6dd2e)).toBeFalse();
  });

  it('keeps the true seed among the candidates when some stats are unknown', () => {
    const secret = 98_765;
    const full = [observe(secret, 0), observe(advanceSeed(secret), 1)];
    const partial = [observe(secret, 0, BASE_RATES, 2, roomy, ['str', 'def', 'cha']), observe(advanceSeed(secret), 1, BASE_RATES, 2, roomy, ['hp'])];
    const exact = matchesIn(compileSearch({ observations: full }), 0, 200_000);
    const loose = matchesIn(compileSearch({ observations: partial }), 0, 200_000);
    expect(exact).toContain(secret);
    expect(loose).toContain(secret);
    expect(loose.length).toBeGreaterThanOrEqual(exact.length);
  });

  it('groups candidates that lead to the same next seed', () => {
    expect(advanceSeed(27785)).toBe(advanceSeed(46078));
    expect(equivalentCandidates([27785, 1, 46078])).toEqual([[27785, 46078], [1]]);
    expect(equivalentCandidates([])).toEqual([]);
  });

  it('scans in worker-free slices, stops at a match and resumes without skipping or repeating seeds', (done) => {
    const secret = 50_000;
    const weak = compileSearch({ observations: [observe(secret, 0)] });
    const strong = compileSearch({ observations: [observe(secret, 0), observe(advanceSeed(secret), 1), observe(advanceSeedBy(secret, 2), 2)] });
    const expected = matchesIn(weak, 0, 1 << 17);
    expect(expected.length).toBeGreaterThan(2);
    const runner = new SeedSearchRunner(null);
    const found: number[] = [];
    const progress: number[] = [];
    const nonIncreasing = (values: number[]) => values.every((value, index) => index === 0 || value <= values[index - 1]);
    runner.scan(weak, [{ start: 0, end: 1 << 17 }], {
      match: (seed) => {
        found.push(seed);
        return found.length === 2;
      },
      progress: (remaining) => progress.push(rangeSize(remaining)),
      finished: (remaining: SeedRange[]) => {
        expect(found).toEqual(expected.slice(0, 2));
        expect(remaining).toEqual([{ start: found[1] + 1, end: 1 << 17 }]);
        expect(runner.running).toBeFalse();
        // Resuming continues after the second match: nothing before it is checked again.
        const resumed: number[] = [];
        const resumedProgress: number[] = [];
        runner.scan(weak, remaining, {
          match: (seed) => (resumed.push(seed), false),
          progress: (left) => resumedProgress.push(rangeSize(left)),
          finished: (left) => {
            expect(left).toEqual([]);
            expect([...found, ...resumed]).toEqual(expected);
            expect(nonIncreasing(progress)).toBeTrue();
            expect(nonIncreasing(resumedProgress)).toBeTrue();
            expect(resumedProgress[0]).toBeLessThanOrEqual(rangeSize(remaining));
            const strongMatches: number[] = [];
            runner.scan(strong, [{ start: 0, end: 1 << 17 }], {
              match: (seed) => (strongMatches.push(seed), false),
              progress: () => undefined,
              finished: () => {
                expect(strongMatches).toEqual([secret]);
                done();
              },
            }, { sliceSize: 1 << 14, chunk: 1 << 15 });
          },
        }, { sliceSize: 1 << 12, chunk: 1 << 15 });
      },
    }, { sliceSize: 1 << 12 });
  });

  it('reports the unchecked seeds when cancelled', (done) => {
    const runner = new SeedSearchRunner(null);
    const compiled = compileSearch({ observations: [observe(7, 0), observe(advanceSeed(7), 1)] });
    let updates = 0;
    runner.scan(compiled, [{ start: 0, end: 1 << 20 }], {
      match: () => false,
      progress: (remaining) => {
        if (++updates < 2) return;
        const left = runner.cancel();
        expect(rangeSize(left)).toBe(rangeSize(remaining));
        expect(rangeSize(left)).toBeLessThan(1 << 20);
        expect(runner.running).toBeFalse();
        expect(runner.cancel()).toEqual([]);
        setTimeout(done, 30);
      },
      finished: () => fail('a cancelled scan does not finish'),
    }, { sliceSize: 1 << 12, chunk: 1 << 18 });
  });

  it('scans in Web Workers', (done) => {
    const secret = 300_000;
    const runner = new SeedSearchRunner();
    const found: number[] = [];
    runner.scan(compileSearch({ observations: [observe(secret, 0), observe(advanceSeed(secret), 1)] }),
      [{ start: 1 << 18, end: 1 << 19 }], {
        match: (seed) => (found.push(seed), false),
        progress: () => undefined,
        finished: (remaining) => {
          expect(remaining).toEqual([]);
          expect(found).toContain(secret);
          done();
        },
      }, { workers: 2, chunk: 1 << 16 });
  });

  for (const workers of [false, true]) {
    it(`re-checks candidates before scanning ranges, reporting combined progress ${workers ? 'with workers' : 'without workers'}`, (done) => {
      const secret = 50_000;
      const weak = compileSearch({ observations: [observe(secret, 0)] });
      const strong = compileSearch({ observations: [observe(secret, 0), observe(advanceSeed(secret), 1), observe(advanceSeedBy(secret, 2), 2)] });
      const cached = matchesIn(weak, 0, 1 << 16);
      const range = { start: 1 << 16, end: 1 << 17 };
      const runner = workers ? new SeedSearchRunner() : new SeedSearchRunner(null);
      const matches: number[] = [];
      const progress: [number, number][] = [];
      runner.run(strong, { candidates: [Uint32Array.from(cached.slice(0, 3)), Uint32Array.from(cached.slice(3))], ranges: [range] }, {
        matches: (batch) => matches.push(...batch),
        progress: (checked, total) => progress.push([checked, total]),
        finished: (remaining) => {
          expect(remaining).toEqual({ ranges: [], candidates: [] });
          expect(matches.sort((a, b) => a - b)).toEqual([secret, ...matchesIn(strong, range.start, range.end)]);
          const total = cached.length + range.end - range.start;
          expect(progress.every(([, of]) => of === total)).toBeTrue();
          expect(progress.every(([checked], index) => index === 0 || checked >= progress[index - 1][0])).toBeTrue();
          done();
        },
      }, { workers: 2, chunk: 1 << 13, candidateChunk: 4, sliceSize: 1 << 11 });
    });
  }

  it('returns unchecked candidates and seeds when a pass is cancelled', (done) => {
    const weak = compileSearch({ observations: [observe(50_000, 0)] });
    const candidates = Uint32Array.from(matchesIn(weak, 0, 1 << 16));
    const runner = new SeedSearchRunner(null);
    const reported: number[] = [];
    let updates = 0;
    runner.run(weak, { candidates: [candidates], ranges: [{ start: 1 << 16, end: 1 << 18 }] }, {
      matches: (batch) => reported.push(...batch),
      progress: () => {
        if (++updates < 2) return;
        const left = runner.cancelWork();
        const unchecked = left.candidates.flatMap((seeds) => [...seeds]);
        // Every candidate is either reported as still matching or returned for the next pass.
        expect([...reported.filter((seed) => seed < 1 << 16), ...unchecked].sort((a, b) => a - b)).toEqual([...candidates]);
        expect(left.ranges).toEqual([{ start: 1 << 16, end: 1 << 18 }]);
        expect(runner.running).toBeFalse();
        setTimeout(done, 30);
      },
      finished: () => fail('a cancelled pass does not finish'),
    }, { candidateChunk: 1 << 20, sliceSize: 2 });
  });

  for (const workers of [false, true]) {
    it(`collects every candidate in batches ${workers ? 'with workers' : 'without workers'}`, (done) => {
      const compiled = compileSearch({ observations: [observe(50_000, 0)] });
      const ranges = [{ start: 0, end: 1 << 15 }, { start: 1 << 16, end: (1 << 16) + (1 << 15) }];
      const expected = ranges.flatMap((range) => matchesIn(compiled, range.start, range.end));
      const runner = workers ? new SeedSearchRunner() : new SeedSearchRunner(null);
      const matches: number[] = [];
      runner.scan(compiled, ranges, {
        match: () => { fail('batch scans should not report individual matches'); return false; },
        matches: (batch) => matches.push(...batch),
        progress: () => undefined,
        finished: (remaining) => {
          expect(remaining).toEqual([]);
          expect(matches.sort((a, b) => a - b)).toEqual(expected);
          done();
        },
      }, { workers: 2, chunk: 1 << 14, sliceSize: 1 << 12 });
    });
  }
});
