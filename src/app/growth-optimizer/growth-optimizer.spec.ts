import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import unitClassData from '../data/unit-classes.json';
import { RNG_STAT_ORDER } from '../models/deterministic-growth';
import { fromStatArray, optimizeGrowth, OptimizerRequest, OptimizerResult } from '../models/growth-optimizer';
import { STAT_KEYS, StatKey, UnitClass } from '../models/growth.models';
import { migrateSave } from '../models/seed-save';
import { SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { GrowthDataService } from '../services/growth-data.service';
import { SeedMapperStateService } from '../services/seed-mapper-state.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { SpoilerService } from '../services/spoiler.service';
import { GrowthOptimizerDialogComponent } from './growth-optimizer-dialog.component';
import { GrowthOptimizerRunner } from './growth-optimizer-runner';
import { captureTimeline, OptimizerSettings, planSnapshot, prepareOptimization, PreparedOptimization } from './optimizer-timeline';

const SEED = 0x15782a84;
const classId = (name: string) => (unitClassData as UnitClass[]).find((unitClass) => unitClass.name === name)!.id;

describe('Growth optimizer in the Planner', () => {
  let fixture: ComponentFixture<SeedMapperPageComponent>;
  let page: SeedMapperPageComponent;
  let state: SeedMapperStateService;
  let storage: SeedSaveStorageService;
  let data: GrowthDataService;

  const open = (unitName = 'Cai', seed: number | null = SEED) => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [SeedMapperPageComponent], providers: [provideRouter([])] });
    TestBed.inject(SpoilerService).setAllHidden(false);
    state = TestBed.inject(SeedMapperStateService);
    storage = TestBed.inject(SeedSaveStorageService);
    data = TestBed.inject(GrowthDataService);
    fixture = TestBed.createComponent(SeedMapperPageComponent);
    page = fixture.componentInstance;
    state.reset();
    state.setUnit((data as unknown as { units: { id: number; name: string }[] }).units.find((unit) => unit.name === unitName)!.id);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 12));
    if (seed !== null) page.updateDeterministicSettings({ seed, slot: 0, part3Level: 45 });
    settle();
  };
  const settle = () => {
    for (let pass = 0; pass < 4; pass++) fixture.detectChanges();
  };
  const mountId = (name: string) => {
    let found = -1;
    data.getMounts().subscribe((mounts) => found = mounts.find((mount) => mount.name === name)!.id);
    return found;
  };
  const prepare = (change: Partial<OptimizerSettings> = {}): PreparedOptimization => prepareOptimization(page, page.optimizerContext()!, captureTimeline(page)!, {
    lockedLevel: 1, route: 'Cai', part3Level: 45, targets: [1, 4], maxExams: 6, maxFailures: 0, maxChance: 80, suggestClass: () => true,
    enabledMounts: new Map([[mountId('Wild Horse'), 3], [mountId('Black Horse'), 5]]), beamWidths: [3], ...change,
  });
  const baseStats = () => page.endStatsOf(page.focusedTimeline()!).map((total) => total.baseValue);
  const inOrder = (stats: ArrayLike<number>) => STAT_KEYS.map((stat: StatKey) => fromStatArray(stats)[stat]);
  const saveAndOpen = (prepared: PreparedOptimization, result: OptimizerResult) => {
    expect(page.saveOptimizedPlan(prepared.source.map, 'Optimized', (snapshot) => planSnapshot(snapshot, prepared, result.best.steps))).toBeNull();
    if (page.pending()) page.confirmPending();
    settle();
  };
  /** The opened plan must need no corrections from the Planner and end on the promised stats. */
  const expectExactReplay = (prepared: PreparedOptimization, result: OptimizerResult) => {
    expect(page.sectionViews().length).toBe(1);
    const view = page.focusedTimeline()!;
    expect(page.endLevelOf(view)).toBe(99);
    expect(baseStats()).toEqual(inOrder(result.best.stats));
    expect(page.deterministic.predictedRowPlans()).toEqual([]);
    view.section.rows.forEach((row, index) => {
      expect(page.deterministic.rowPrediction(view, index)!.conflicts).toEqual([]);
      if (row.exam) expect(page.deterministic.inlineExamPrediction(view, index)!.conflict).toBeFalse();
      const step = result.best.steps.find((entry) => entry.level === page.levelOf(view, index));
      if (!step) return;
      const profile = prepared.request.profiles[step.profile];
      expect(page.rowClassId(view, index)).toBe(prepared.catalog.classes[profile.classIndex].id);
      expect(page.rowMount(view, index).mount?.id ?? null).toBe(profile.mountId);
      expect(page.rowMount(view, index).level).toBe(profile.bondLevel);
      expect(page.rowGrowth(view, index)).toEqual(fromStatArray(step.rates));
    });
  };

  it('compares the plan on screen and saves one that the Planner replays exactly', () => {
    open();
    const original = storage.create('Original', JSON.parse(JSON.stringify((page as unknown as { currentDto(): unknown }).currentDto())));
    const before = JSON.stringify(original.seed);
    const prepared = prepare();
    const result = optimizeGrowth(prepared.request);
    expect(inOrder(result.current!.stats)).toEqual(baseStats() as number[]);
    expect(result.current!.violations).toEqual([]);
    expect(result.best.exams).toBeGreaterThan(0);
    expect(result.best.stats[1] + result.best.stats[4]).toBeGreaterThan(result.current!.stats[1] + result.current!.stats[4]);

    saveAndOpen(prepared, result);
    expectExactReplay(prepared, result);
    expect(JSON.stringify(storage.get(original.id)!.seed)).toBe(before);

    const saved = storage.saves().find((save) => save.name === 'Optimized')!;
    page.requestLoad(migrateSave(JSON.parse(JSON.stringify(saved))));
    if (page.pending()) page.confirmPending();
    settle();
    expectExactReplay(prepared, result);
  });

  it('keeps branches, exams and boosters up to the current level, under a new Part 3 level', () => {
    open();
    const root = state.seedMap().sections[0];
    const exam = page.deterministic.seedAt(8)!;
    const passes = page.examPredictor(8)!(99).passed;
    expect(exam).not.toBeNull();
    const branch = state.addBranch(root.id, root.rows[7].id, { classId: classId('Soldier'), chance: 99, passed: passes })!;
    page.timelineFocusId.set(branch);
    settle();
    const rows = () => state.seedMap().sections.find((section) => section.id === branch)!.rows;
    expect(state.setBoosters(branch, [{ rowId: rows()[2].id, counts: { str: 1 } }, { rowId: rows()[20].id, counts: { spd: 2, mov: 1 } }])).toBeNull();
    settle();

    const same = prepare({ lockedLevel: 15 });
    const at15 = STAT_KEYS.map((stat) => 99 - page.statRoomAt(page.focusedTimeline()!, 15 - page.focusedTimeline()!.firstLevel + 1, stat));
    expect(inOrder(same.locked.stats)).toEqual(at15);
    expect(inOrder(optimizeGrowth(same.request).current!.stats)).toEqual(baseStats() as number[]);

    const prepared = prepare({ lockedLevel: 15, part3Level: 12, route: 'Leda' });
    const result = optimizeGrowth(prepared.request);
    const source = prepared.source;
    saveAndOpen(prepared, result);
    expectExactReplay(prepared, result);
    expect(page.deterministic.settings().part3Level).toBe(12);
    const copy = state.seedMap().sections[0];
    expect(copy.rows[8].exam).toEqual({ classId: classId('Soldier'), chance: 99, passed: passes });
    expect(copy.boosters!.map((use) => [copy.rows.findIndex((row) => row.id === use.rowId), use.counts])).toEqual([
      [source.levels.findIndex((entry) => entry.boosters.str), { str: 1 }],
      [source.levels.findIndex((entry) => entry.boosters.spd), { spd: 2, mov: 1 }],
    ]);
  });

  it('changes only the mount when that is all that helps, and not before Part 3 on other routes', () => {
    open('Dietrich');
    state.addAvailableClass(classId('Light Cavalry'));
    state.setClass(state.seedMap().sections[0].id, classId('Light Cavalry'));
    settle();
    const prepared = prepare({
      route: 'Dietrich', maxExams: 0, targets: [3, 4], part3Level: 30, suggestClass: (unitClass) => unitClass.name === 'Light Cavalry',
    });
    const result = optimizeGrowth(prepared.request);
    expect(result.best.classChanges).toBe(0);
    expect(result.best.mountChanges).toBeGreaterThan(0);
    for (const step of result.best.steps) {
      if (step.level < 30) expect(prepared.request.profiles[step.profile].access).toBe('base');
    }
    saveAndOpen(prepared, result);
    expectExactReplay(prepared, result);
  });

  it('refuses to start from a recorded level that contradicts the seed', () => {
    open();
    const { id, rows } = state.seedMap().sections[0];
    const wrong = STAT_KEYS.find((stat) => rows[0].marks[stat] === 0)!;
    state.setMarks([{ sectionId: id, rowId: rows[0].id }], wrong, 1);
    settle();
    expect(captureTimeline(page)!.recordedLevel).toBe(2);
    expect(() => prepare({ lockedLevel: 2 })).toThrowError(/Lv 2 does not match the seed/);
  });

  it('is unavailable until a seed is applied', () => {
    open('Cai', null);
    expect(page.optimizerProblem()).toContain('seed');
    page.updateDeterministicSettings({ seed: SEED, slot: 0 });
    settle();
    expect(page.optimizerProblem()).toBeNull();
  });

  it('runs from the dialog in a worker and saves the result as a new plan', async () => {
    open();
    const host = fixture.nativeElement as HTMLElement;
    const button = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((entry) => entry.textContent!.trim() === text)!;
    button('Optimize Stats').click();
    settle();
    const dialog = fixture.debugElement.query((node) => node.componentInstance instanceof GrowthOptimizerDialogComponent)
      .componentInstance as GrowthOptimizerDialogComponent;
    button('Optimize').click();
    settle();
    expect(host.querySelector('.optimizer-error')!.textContent).toContain('route');
    const route = host.querySelector<HTMLSelectElement>('.optimizer-route')!;
    route.value = 'Theodora';
    route.dispatchEvent(new Event('change'));
    button('Str').click();
    dialog.setDepth('quick');
    dialog.maxExams.set(3);
    settle();
    button('Optimize').click();
    settle();
    expect(host.querySelector('.optimizer-bar')).not.toBeNull();
    for (let wait = 0; wait < 1000 && !dialog.result() && !dialog.error(); wait++) await new Promise((resolve) => setTimeout(resolve, 20));
    settle();
    expect(dialog.error()).toBeNull();
    expect(host.querySelectorAll('.optimizer-steps li').length).toBeGreaterThan(0);
    const expected = inOrder(dialog.result()!.result.best.stats);
    expect(expected[STAT_KEYS.indexOf('str')]).toBe(dialog.result()!.result.best.stats[RNG_STAT_ORDER.indexOf('str')]);
    button('Save as new plan').click();
    settle();
    expect(storage.saves().map((save) => save.name)).toEqual(['Cai · Optimized Str']);
    expect(page.pending()?.kind).toBe('load');
    page.confirmPending();
    settle();
    expect(baseStats()).toEqual(expected);
  });
});

describe('GrowthOptimizerRunner', () => {
  const request: OptimizerRequest = {
    seed: SEED, startLevel: 1, endLevel: 6, stats: [20, 10, 10, 10, 10, 10, 10, 10, 10], owned: [0], startProfile: 0, previousExamFailed: false,
    classes: [{ id: 1, name: 'Alpha', reclassLevel: 1, examLevel: 1, guaranteedExam: false, floors: null, suggested: true }],
    profiles: [{ classIndex: 0, mountId: null, bondLevel: null, access: 'none', owned: true, suggested: true, rates: [{ fromLevel: 1, values: new Array(9).fill(50) }] }],
    boosters: [], targets: [1], route: 'Cai', part3Level: null, maxExams: 0, maxFailures: 0, maxChance: 80, currentPlan: null, beamWidths: [2],
  };
  const wait = () => new Promise((resolve) => setTimeout(resolve, 100));

  it('works without workers, reports errors, and delivers nothing after a cancel', async () => {
    const runner = new GrowthOptimizerRunner(null);
    const events: string[] = [];
    const handlers = { progress: () => events.push('progress'), finished: () => events.push('finished'), failed: (message: string) => events.push(message) };
    runner.run(request, handlers);
    await wait();
    expect(events.at(-1)).toBe('finished');
    expect(events).toContain('progress');
    expect(runner.running).toBeFalse();
    events.length = 0;
    runner.run({ ...request, targets: [] }, handlers);
    await wait();
    expect(events).toEqual(['Choose at least one stat to optimize.']);
    events.length = 0;
    runner.run(request, handlers);
    runner.cancel();
    await wait();
    expect(events).toEqual([]);
  });
});
