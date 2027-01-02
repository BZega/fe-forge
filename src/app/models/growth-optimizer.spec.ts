import { advanceSeed, PERCENT_SCALE, simulateExam } from './deterministic-growth';
import {
  optimizeGrowth, OptimizerClass, OptimizerProfile, OptimizerRequest, passingChance, PlanAction, planRank, PlanReplay, replayPlan, simplifyPlan, targetScore,
} from './growth-optimizer';

const SEED = 0x15782a84;
const ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8];

const unitClass = (name: string, change: Partial<OptimizerClass> = {}): OptimizerClass => ({
  id: name.charCodeAt(0), name, reclassLevel: 1, examLevel: 1, guaranteedExam: false, floors: null, suggested: true, ...change,
});
const profile = (classIndex: number, values: number[], change: Partial<OptimizerProfile> = {}): OptimizerProfile => ({
  classIndex, mountId: null, bondLevel: null, access: 'none', owned: true, suggested: true, rates: [{ fromLevel: 1, values }], ...change,
});

/** Three classes, one of them mounted with a base mount and a named mount. */
function request(change: Partial<OptimizerRequest> = {}): OptimizerRequest {
  return {
    seed: SEED, startLevel: 10, endLevel: 14, stats: [20, 10, 10, 10, 10, 10, 10, 10, 10], owned: [0], startProfile: 0, previousExamFailed: false,
    classes: [unitClass('Alpha'), unitClass('Bravo', { floors: [0, 13, 0, 12, 0, 0, 0, 0, 0] }), unitClass('Charlie')],
    profiles: [
      profile(0, [60, 40, 25, 45, 40, 35, 30, 30, 35]),
      profile(1, [70, 60, 5, 40, 30, 35, 45, 15, 30]),
      profile(2, [40, 20, 55, 45, 50, 35, 20, 45, 30], { mountId: 24, access: 'base' }),
      profile(2, [40, 35, 55, 50, 60, 35, 20, 45, 30], { mountId: 7, bondLevel: 3, access: 'ordinary' }),
    ],
    boosters: [], targets: ALL, route: 'Cai', part3Level: null, maxExams: 4, maxFailures: 0, maxChance: 100, currentPlan: null,
    beamWidths: [24], ...change,
  };
}

/** Every legal plan, tried one by one. */
function bestByExhaustion(input: OptimizerRequest): PlanReplay {
  let best: PlanReplay | null = null;
  const visit = (actions: PlanAction[], seed: number) => {
    const level = input.startLevel + actions.length;
    if (actions.length) {
      const partial = replayPlan({ ...input, endLevel: level }, actions);
      if (partial.violations.length) return;
      if (level === input.endLevel) {
        if (!best || planRank(input, partial) > planRank(input, best)) best = partial;
        return;
      }
    }
    const { roll } = simulateExam(seed, 100);
    const needed = passingChance(roll);
    input.profiles.forEach((_, index) => {
      visit([...actions, { event: { kind: 'stay' }, profile: index }], advanceSeed(seed));
      input.classes.forEach((candidate, classIndex) => {
        visit([...actions, { event: { kind: 'reclass', classIndex }, profile: index }], advanceSeed(seed));
        const afterExam = advanceSeed(advanceSeed(seed));
        for (const keepClass of [false, true]) {
          visit([...actions, { event: { kind: 'exam', classIndex, chance: candidate.guaranteedExam ? 100 : needed, passed: true, keepClass }, profile: index }], afterExam);
        }
        if (input.maxFailures && needed > 1) {
          visit([...actions, { event: { kind: 'exam', classIndex, chance: needed - 1, passed: false, keepClass: false }, profile: index }], afterExam);
        }
      });
    });
  };
  visit([], input.seed);
  return best!;
}

describe('growth optimizer', () => {
  it('needs the next whole percent to pass a roll that lands exactly on one', () => {
    expect(passingChance(42 * PERCENT_SCALE)).toBe(43);
    expect(passingChance(42 * PERCENT_SCALE - 1)).toBe(42);
    expect(passingChance(0)).toBe(1);
  });

  it('prefers even stats at the same total', () => {
    expect(targetScore([80, 79], [0, 1])).toBeGreaterThan(targetScore([99, 60], [0, 1]));
    expect(targetScore([80, 79], [1])).toBe(79);
  });

  it('matches an exhaustive search of every legal plan', () => {
    const cases: Partial<OptimizerRequest>[] = [
      {}, { targets: [1] }, { targets: [2, 4] }, { seed: 12345 }, { seed: 987654321, targets: [6] },
      { part3Level: 12 }, { route: 'Leda', part3Level: 13 }, { maxExams: 0, owned: [0, 1, 2] }, { maxChance: 45 },
      { stats: [99, 97, 98, 99, 98, 97, 99, 98, 99], targets: ALL }, { maxFailures: 1, endLevel: 13 },
      { boosters: [{ level: 12, stats: [0, 2, 0, 0, 2, 0, 0, 0, 0] }] },
    ];
    for (const change of cases) {
      const input = request({ endLevel: 13, ...change });
      const expected = bestByExhaustion(input);
      const { best } = optimizeGrowth(input);
      expect(best.violations).toEqual([]);
      const summary = (plan: PlanReplay) => [targetScore(plan.stats, input.targets), plan.failures, plan.exams, plan.classChanges + plan.mountChanges];
      expect(summary(best)).withContext(JSON.stringify(change)).toEqual(summary(expected));
    }
  });

  it('only fails an exam when allowed', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const input = request({ seed, endLevel: 30, maxExams: 12 });
      expect(optimizeGrowth(input).best.failures).toBe(0);
      const { best } = optimizeGrowth({ ...input, maxFailures: 2 });
      expect(best.failures).toBeLessThanOrEqual(2);
      expect(best.violations).toEqual([]);
    }
  });

  it('respects exam and reclass gates separately', () => {
    const classes = [unitClass('Alpha'), unitClass('Master', { examLevel: 12, reclassLevel: 20 }), unitClass('Locked', { examLevel: null })];
    const input = request({ classes, endLevel: 24, targets: [1] });
    const { best } = optimizeGrowth(input);
    for (const step of best.steps) {
      if (step.event.kind === 'exam') {
        expect(step.event.classIndex).toBe(1);
        expect(step.level).toBeGreaterThanOrEqual(12);
      }
      if (step.event.kind === 'reclass' && step.event.classIndex === 1) expect(step.level).toBeGreaterThanOrEqual(20);
    }
  });

  it('uses a named mount only from Part 3 on other routes', () => {
    const input = request({ owned: [0, 2], startProfile: 2, maxExams: 0, targets: [4], endLevel: 20, route: 'Theodora', part3Level: 15 });
    const mounted = (plan: PlanReplay) => plan.steps.filter((step) => step.profile === 3).map((step) => step.level);
    const levels = mounted(optimizeGrowth(input).best);
    expect(levels.length).toBeGreaterThan(0);
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(15);
    expect(mounted(optimizeGrowth({ ...input, part3Level: null }).best)).toEqual([]);
  });

  it('never returns less than a legal current plan, and keeps it on a tie', () => {
    const input = request({ endLevel: 20, maxExams: 6 });
    const good = optimizeGrowth({ ...input, beamWidths: [64] }).best;
    const actions = good.steps.map(({ event, profile: index }) => ({ event, profile: index }));
    const result = optimizeGrowth({ ...input, beamWidths: [1], currentPlan: actions });
    expect(planRank(input, result.best)).toBeGreaterThanOrEqual(planRank(input, good));
    expect(optimizeGrowth({ ...input, beamWidths: [64], currentPlan: actions }).unchanged).toBeTrue();
  });

  it('reports why a current plan breaks the rules instead of returning it', () => {
    const input = request({ owned: [0, 2], startProfile: 2, route: 'Leda', maxExams: 0, endLevel: 12 });
    const result = optimizeGrowth({ ...input, currentPlan: [{ event: { kind: 'stay' }, profile: 3 }, { event: { kind: 'stay' }, profile: 3 }] });
    expect(result.current!.violations.length).toBe(2);
    expect(result.best.violations).toEqual([]);
    expect(result.best.steps.some((step) => step.profile === 3)).toBeFalse();
  });

  it('removes class changes that gain nothing', () => {
    const input = request({ classes: [unitClass('Alpha'), unitClass('Twin')], owned: [0, 1], endLevel: 16,
      profiles: [profile(0, [50, 50, 50, 50, 50, 50, 50, 50, 50]), profile(1, [50, 50, 50, 50, 50, 50, 50, 50, 50])] });
    const wasteful = Array.from({ length: 6 }, (_, index): PlanAction => ({ event: { kind: 'reclass', classIndex: (index + 1) % 2 }, profile: (index + 1) % 2 }));
    const before = replayPlan(input, wasteful);
    const after = replayPlan(input, simplifyPlan(input, wasteful));
    expect(before.classChanges).toBe(6);
    expect(after.classChanges).toBe(0);
    expect(after.stats).toEqual(before.stats);
  });

  it('gives the same answer every time, and a deeper search is never worse', () => {
    const input = request({ endLevel: 30, maxExams: 8, targets: [1, 4] });
    const quick = optimizeGrowth({ ...input, beamWidths: [2] });
    expect(optimizeGrowth({ ...input, beamWidths: [2] })).toEqual(quick);
    expect(planRank(input, optimizeGrowth({ ...input, beamWidths: [2, 8] }).best)).toBeGreaterThanOrEqual(planRank(input, quick.best));
  });
});
