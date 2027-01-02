import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter } from '@angular/router';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';
import { advanceSeed, advanceSeedBy, EXPERIMENTAL_RULES, formatSeed, RNG_STAT_ORDER, rollPercent, simulateExam, simulateLevelUp } from '../models/deterministic-growth';
import { mountBonusAt, STAT_KEYS, Unit, UnitClass } from '../models/growth.models';
import { levelUpGrowth } from '../models/recruitment.models';
import { migrateSave } from '../models/seed-save';
import { SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { SearchableSelectComponent } from '../searchable-select/searchable-select.component';
import { SeedSearchRunner } from '../seed-search/seed-search-runner';
import { MAX_LEVEL, SeedMapperStateService } from '../services/seed-mapper-state.service';
import { SeedSerializerService } from '../services/seed-serializer.service';
import { GrowthDataService } from '../services/growth-data.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { SpoilerService } from '../services/spoiler.service';
import { AutoSeedFinder, AutoSeedFinderOptions, SEED_FINDER_OPTIONS } from './auto-seed-finder';
import { predictedMarks } from './deterministic-timeline';

const classes = unitClassData as UnitClass[];
const classId = (name: string) => classes.find((unitClass) => unitClass.name === name)!.id;
const unitId = (name: string) => (unitData as Pick<Unit, 'id' | 'name'>[]).find((unit) => unit.name === name)!.id;
const SECRET = 0x15782a84;

describe('Experimental Growth Mapper', () => {
  let state: SeedMapperStateService;

  const render = (experimental = true, levels = 4, finder: AutoSeedFinderOptions = {}) => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SeedMapperPageComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: experimental ? { experimental: true } : {} } } },
        { provide: SEED_FINDER_OPTIONS, useValue: finder },
      ],
    });
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    fixture.componentInstance.betaView.set(experimental);
    state = TestBed.inject(SeedMapperStateService);
    state.reset();
    state.setUnit(unitId('Cai'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 10));
    for (let index = 1; index < levels; index++) state.addLevel(state.seedMap().sections[0].id);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, host: fixture.nativeElement as HTMLElement };
  };
  const seed = () => state.seedMap().sections[0];
  const recordPrediction = (page: SeedMapperPageComponent, rowIndex: number) => {
    const view = page.sectionViews()[0];
    const prediction = page.deterministic.rowPrediction(view, rowIndex)!;
    for (const stat of STAT_KEYS) {
      if (prediction.result.finalGains[stat] > 0 && (page.rowGrowth(view, rowIndex)![stat] < 100)) {
        state.toggleStat(seed().id, seed().rows[rowIndex].id, stat);
      }
    }
    return prediction;
  };
  const recordFrom = (page: SeedMapperPageComponent, secret: number, rowIndex: number) => {
    const view = page.sectionViews()[0];
    const growth = page.rowGrowth(view, rowIndex)!;
    const result = simulateLevelUp(advanceSeedBy(secret, page.slotOf(view, rowIndex)), growth, page.deterministic.roomAt(view, rowIndex),
      page.deterministic.minimumAt(page.levelOf(view, rowIndex)), EXPERIMENTAL_RULES);
    for (const stat of STAT_KEYS) {
      if (result.finalGains[stat] > 0 && growth[stat] < 100) state.toggleStat(seed().id, seed().rows[rowIndex].id, stat);
    }
  };
  const recordBranchFrom = (page: SeedMapperPageComponent, sectionId: number, secret: number, rowIndex: number) => {
    const view = page.sectionViews().find((section) => section.section.id === sectionId)!;
    const growth = page.rowGrowth(view, rowIndex)!;
    const result = simulateLevelUp(advanceSeedBy(secret, page.slotOf(view, rowIndex)), growth,
      page.deterministic.roomAt(view, rowIndex), page.deterministic.minimumAt(page.levelOf(view, rowIndex)), EXPERIMENTAL_RULES);
    for (const stat of STAT_KEYS) {
      if (result.finalGains[stat] > 0 && growth[stat] < 100) state.toggleStat(sectionId, view.section.rows[rowIndex].id, stat);
    }
  };
  const smallSearch = (start: number, size: number): AutoSeedFinderOptions => ({
    space: { start, end: start + size }, runner: new SeedSearchRunner(null), scan: { sliceSize: 1 << 12 },
  });
  const settle = async (finder: AutoSeedFinder) => {
    for (let wait = 0; wait < 2000 && finder.status() === 'searching'; wait++) await new Promise((resolve) => setTimeout(resolve, 2));
  };

  it('defaults to Planner and switches modes as a new map, preserving saved maps', () => {
    const { page, host } = render();
    expect(page.experimental).toBeTrue();
    expect(page.betaView()).toBeTrue();
    expect(Array.from(host.querySelectorAll('.view-switch-button')).map((button) => button.textContent!.trim()))
      .toEqual(['Planner', 'Mapper']);
    expect(host.querySelector('.deterministic-toggle')).toBeNull();
    expect(host.querySelector('h1')!.textContent).toContain('Growth Planner');
    expect(host.querySelector('app-character-info')).not.toBeNull();
    expect(host.querySelector('[aria-label="Seed setup"] .part3-level button')!.textContent).toContain('+Set Lv');
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Saved map', serializer.toDto(state.snapshot()));
    page.requestMode(false);
    expect(page.pending()?.kind).toBe('mode');
    page.cancelPending();
    expect(page.experimental).toBeTrue();
    page.requestMode(false);
    page.confirmPending();
    expect(page.experimental).toBeFalse();
    expect(state.seedMap().unitId).toBeNull();
    expect(storage.get(saved.id)!.seed).toEqual(saved.seed);
    page.requestMode(true);
    expect(page.pending()).toBeNull();
    expect(page.experimental).toBeTrue();
    expect(page.seedFinder.status()).toBe('idle');
  });

  it('offers a found seed without populating it until confirmed, including after reload', async () => {
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET, 1));
    expect(host.querySelectorAll('.timeline-footer button').length).toBe(2);
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('found');
    expect(page.deterministic.settings().seed).toBeNull();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(state.seedMap().seedPopulated).toBeFalse();
    expect(host.querySelector('.timeline-footer')).toBeNull();
    const buttons = host.querySelectorAll<HTMLButtonElement>('app-seed-notice-dialog .dialog-footer button');
    buttons[0].click();
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeTrue();
    const examAction = Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
      .find((button) => button.textContent!.includes('Exam / Reclass'))!;
    expect(examAction.disabled).toBeFalse();
    examAction.click();
    fixture.detectChanges();
    expect(host.querySelector('app-exam-level-dialog')).not.toBeNull();
    host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="button"]')!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-exam-level-dialog')).toBeNull();
    const serializer = TestBed.inject(SeedSerializerService);
    const saved = TestBed.inject(SeedSaveStorageService).create('Candidate', serializer.toDto(state.snapshot()));
    page.requestLoad(migrateSave(JSON.parse(JSON.stringify(saved))));
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeTrue();
    expect(page.seedFinder.status()).toBe('idle');
    expect(host.querySelector('.timeline-footer')).toBeNull();
    host.querySelector<HTMLButtonElement>('.check-seed')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-notice-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(state.seedMap().seedPopulated).toBeTrue();
    expect(page.endLevelOf(page.focusedTimeline()!)).toBe(99);
    expect(page.needsSeedCheck()).toBeFalse();
    expect(host.querySelector('.timeline-footer')).toBeNull();
  });

  it('locks populated seed inputs, preserves branching, and clears generated rows to resume search', async () => {
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET, 1));
    const root = page.sectionViews()[0];
    recordFrom(page, SECRET, 0);
    page.addLevel(root);
    await settle(page.seedFinder);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-notice-dialog .button--primary')!.click();
    fixture.detectChanges();

    expect(page.seedLocked()).toBeTrue();
    expect(host.querySelector<HTMLInputElement>('.stat-input')!.disabled).toBeTrue();
    expect(host.querySelector<HTMLButtonElement>('.setup-mode button')!.disabled).toBeFalse();
    expect(Array.from(host.querySelectorAll<HTMLButtonElement>('.cell')).every((cell) => cell.disabled)).toBeTrue();
    expect(getComputedStyle(host.querySelector('.cell')!).opacity).toBe('1');
    expect(getComputedStyle(host.querySelector('.unit-picker .field')!).opacity).toBe('1');
    expect(host.querySelector('.cell--predicted, .cell[data-predicted]')).toBeNull();
    expect(host.querySelector('.rng-badge--projected')).toBeNull();
    const populatedBadge = host.querySelector<HTMLButtonElement>('.rng-badge[title="Seed-verified level-up (read-only)"]');
    expect(populatedBadge?.classList.contains('rng-badge--match')).toBeTrue();
    expect(populatedBadge?.textContent?.trim()).toBe('✓');
    expect(page.endLevelOf(page.focusedTimeline()!)).toBe(99);

    host.querySelector<HTMLButtonElement>('.tgrid-add')!.click();
    fixture.detectChanges();
    expect(page.examDialog()?.branch).toBeTrue();
    page.onExamConfirmed({ classId: classId('Diviner'), chance: 0, passed: false });
    fixture.detectChanges();
    expect(page.sectionViews()).toHaveSize(2);
    expect(page.sectionViews().every((view) => page.endLevelOf(view) === 99)).toBeTrue();

    host.querySelector<HTMLButtonElement>('.clear-seed')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.seedLocked()).toBeFalse();
    expect(page.deterministic.settings().seed).toBeNull();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(state.seedMap().seedPopulated).toBeFalse();
    expect(page.sectionViews().every((view) => page.endLevelOf(view) < 99)).toBeTrue();
    expect(page.sectionViews().every((view) => view.section.rows.every((row) => !row.predicted))).toBeTrue();
    expect(host.querySelector<HTMLInputElement>('.stat-input')!.disabled).toBeFalse();
    expect(host.querySelector('.check-seed')).not.toBeNull();
    expect(host.querySelector('.retry-seed')).toBeNull();

    const stat = host.querySelector<HTMLInputElement>('.stat-input')!;
    const original = stat.value;
    stat.dispatchEvent(new Event('change'));
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    stat.value = String(Number(original) + 1);
    stat.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe('');
    expect(host.querySelector<HTMLButtonElement>('.retry-seed')?.textContent).toContain('Retry Search');
    stat.value = original;
    stat.dispatchEvent(new Event('change'));

    page.timelineFocusId.set(seed().id);
    const retryKey = page.seedFinder.retryLevels()[0].key;
    page.openSeedRetry();
    page.retrySeed([retryKey]);
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('found');
    expect(page.seedCleared()).toBeFalse();
  });

  it('keeps the seed while changing Part 3 and adding available classes', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();

    host.querySelector<HTMLButtonElement>('.part3-level button')!.click();
    fixture.detectChanges();
    const input = host.querySelector<HTMLInputElement>('[aria-label="Part 3 begins at level"]')!;
    expect(input.disabled).toBeFalse();
    input.value = '20';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.deterministic.minimumAt(19)).toBe(2);
    expect(page.deterministic.minimumAt(20)).toBe(0);
    const view = page.sectionViews()[0];
    const prediction = page.deterministic.rowPrediction(view, 18)!;
    expect(view.section.rows[18].marks).toEqual(predictedMarks(prediction.result, page.rowGrowth(view, 18)!));

    const startingClass = view.classId;
    host.querySelector<HTMLButtonElement>('.classes-button')!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-picker-dialog')).not.toBeNull();
    page.onPickerConfirmed([...state.seedMap().availableClassIds.map(String), String(classId('Gladiator'))]);
    fixture.detectChanges();
    expect(state.seedMap().availableClassIds).toContain(classId('Gladiator'));
    expect(page.sectionViews()[0].classId).toBe(startingClass);
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(host.querySelector<HTMLInputElement>('.class-picker input')!.disabled).toBeTrue();
  });

  it('can reapply a cleared seed and discards it when a level-up entry changes', () => {
    const { fixture, page, host } = render(true, 1);
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    page.clearFoundSeed();
    fixture.detectChanges();

    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(state.seedMap().seedPopulated).toBeFalse();
    const saved = TestBed.inject(SeedSerializerService).toDto(state.snapshot());
    expect(saved.seedFound).toBe(formatSeed(SECRET));
    expect(saved.seedPopulated).toBeFalse();
    host.querySelector<HTMLButtonElement>('.check-seed')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-notice-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.seedLocked()).toBeTrue();

    page.clearFoundSeed();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.cell:not(:disabled)')!.click();
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe('');
    expect(host.querySelector('.retry-seed')).not.toBeNull();
    expect(host.querySelector('.check-seed')).toBeNull();
  });

  it('navigates to Saves without discarding a seeded map and guards loading another save', () => {
    const { fixture, page, host } = render(true, 1);
    const storage = TestBed.inject(SeedSaveStorageService);
    const serializer = TestBed.inject(SeedSerializerService);
    const other = storage.create('Other map', serializer.toDto(state.snapshot()));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const before = state.snapshot();

    host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[2].click();
    fixture.detectChanges();
    expect(page.setupSource()).toBe('saved');
    expect(page.pending()).toBeNull();
    expect(state.snapshot()).toEqual(before);
    expect(host.querySelector<HTMLInputElement>('.save-selector input')!.disabled).toBeFalse();
    expect(host.querySelector<HTMLButtonElement>('.manage-saves-menu button')!.disabled).toBeFalse();

    page.selectSave(page.saves().findIndex((save) => save.id === other.id));
    expect(page.pending()?.kind).toBe('load');
    page.cancelPending();
    expect(state.snapshot()).toEqual(before);
    page.selectSave(page.saves().findIndex((save) => save.id === other.id));
    page.confirmPending();
    fixture.detectChanges();
    expect(page.selectedSave()?.id).toBe(other.id);
    expect(page.deterministic.settings().seed).toBeNull();
  });

  it('does not show Retry Search with Clear Seed after loading a seeded save', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const seeded = TestBed.inject(SeedSaveStorageService).create(
      'Seeded map', TestBed.inject(SeedSerializerService).toDto(state.snapshot()),
    );
    page.clearFoundSeed();
    fixture.detectChanges();
    expect(host.querySelector('.check-seed')).not.toBeNull();
    page.requestLoad(seeded);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(host.querySelector('.clear-seed')).not.toBeNull();
    expect(host.querySelector('.retry-seed')).toBeNull();
    expect(host.querySelector('.clear-seed')!.parentElement).toBe(host.querySelector('.part3-level')!.parentElement);
  });

  it('starts a new map when changing the starting unit after confirmation', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    expect(host.querySelector<HTMLInputElement>('.unit-picker input')!.disabled).toBeFalse();
    page.onUnitChange(unitId('Klapka'));
    expect(page.pending()?.kind).toBe('unit');
    expect(page.deterministic.settings().seed).toBe(SECRET);
    page.confirmPending();
    fixture.detectChanges();
    expect(state.seedMap().unitId).toBe(unitId('Klapka'));
    expect(page.deterministic.settings().seed).toBeNull();
  });

  it('updates a map saved during a search without marking an unchanged map dirty', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    page.saveToList();
    const save = page.selectedSave()!;
    expect(save).not.toBeNull();
    await settle(page.seedFinder);
    fixture.detectChanges();
    const stored = () => TestBed.inject(SeedSaveStorageService).get(save.id)!;
    expect(stored().seed.seedFound).toBe(formatSeed(SECRET));
    expect(stored().seed.seedPopulated).toBeFalse();
    expect(page.changeCount()).toBe(0);
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(stored().seed.seedPopulated).toBeTrue();
    expect(page.changeCount()).toBe(0);
    page.requestMode(false);
    expect(page.pending()).toBeNull();
    expect(page.betaView()).toBeFalse();
  });

  it('stops searching after Cancel and verifies later entries when the candidate is checked', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    page.seedFinder.dismissNotice();
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('found');
    expect(page.needsSeedCheck()).toBeTrue();
    page.checkSavedSeed();
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
  });

  it('does not invalidate a seed when unsearched blank branch levels become predictions', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const branch = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 0, passed: false })!;
    state.addLevel(branch);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(state.seedMap().seedPopulated).toBeTrue();
  });

  it('cancels a running search when a mode change is confirmed', () => {
    const { page } = render(true, 1, {
      space: { start: 0, end: 1 << 20 }, runner: new SeedSearchRunner(null), scan: { sliceSize: 1 },
    });
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('searching');
    page.requestMode(false);
    page.cancelPending();
    expect(page.seedFinder.status()).toBe('searching');
    page.requestMode(false);
    page.confirmPending();
    expect(page.seedFinder.status()).toBe('idle');
    expect(page.betaView()).toBeFalse();
  });

  it('preserves an old applied seed and saves automatically generated predictions without a switch warning', () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    const { seedFound: _, seedPopulated: __, ...older } = dto;
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Old seeded map', older);
    page.requestLoad(migrateSave(JSON.parse(JSON.stringify(saved))));
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(state.seedMap().seedPopulated).toBeTrue();
    expect(page.endLevelOf(page.focusedTimeline()!)).toBe(99);
    expect(storage.get(saved.id)!.seed.sections[0].predictedRows!.length).toBeGreaterThan(0);
    expect(page.changeCount()).toBe(0);
    page.requestMode(false);
    expect(page.pending()).toBeNull();
  });

  const cacheOf = (finder: AutoSeedFinder) => finder as unknown as { candidates: Uint32Array[]; remaining: { start: number; end: number }[] };
  const cachedCount = (finder: AutoSeedFinder) => cacheOf(finder).candidates.reduce((sum, seeds) => sum + seeds.length, 0);

  it('searches and offers shared level-ups whose local rows are blank', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { page } = render(true, 3, { ...smallSearch(SECRET, 1), runner });
    for (let row = 0; row < 3; row++) recordFrom(page, SECRET, row);
    const branchId = state.addBranch(seed().id, seed().rows[0].id, {
      classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true,
    })!;
    const branch = () => page.sectionViews().find((view) => view.section.id === branchId)!;
    page.timelineFocusId.set(branchId);
    expect(STAT_KEYS.every((stat) => branch().section.rows[0].marks[stat] === 0)).toBeTrue();
    expect(page.deterministic.observedAt(branch(), 0).recorded).toBeTrue();
    expect(page.seedFinder.retryLevels().map((level) => level.sectionId)).toEqual([seed().id, branchId]);
    page.seedFinder.checkSaved(branch());
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 1]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
  });

  it('includes an earlier added row when it shares a recorded level-up', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { page } = render(true, 3, { ...smallSearch(SECRET, 1), runner });
    for (let row = 0; row < 3; row++) recordFrom(page, SECRET, row);
    const branchId = state.addBranch(seed().id, seed().rows[0].id, {
      classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true,
    })!;
    page.timelineFocusId.set(branchId);
    state.addLevel(branchId);
    page.addLevel(page.sectionViews().find((view) => view.section.id === branchId)!);
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 1, 2]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
  });

  it('uses a recorded branch level when an earlier timeline adds its blank shared row', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { page } = render(true, 1, { ...smallSearch(SECRET, 1), runner });
    recordFrom(page, SECRET, 0);
    const branchId = state.addBranch(seed().id, seed().rows[0].id, {
      classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true,
    })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    page.timelineFocusId.set(seed().id);
    state.addLevel(seed().id);
    page.addLevel(page.sectionViews()[0]);
    const root = page.sectionViews()[0];
    expect(page.rowOwner(root, 1).view.section.id).toBe(branchId);
    expect(page.deterministic.observedAt(root, 1).recorded).toBeTrue();
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 1]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
  });

  it('keeps cross-class inferred increases display-only during seed searches', () => {
    const { page } = render(true, 3, smallSearch(SECRET, 1));
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    for (const stat of ['str', 'def', 'spd'] as const) state.toggleStat(branchId, branch.section.rows[0].id, stat);
    const root = page.sectionViews()[0];
    const visible = page.effectiveRow(page.rowGrowth(root, 2), root.section.rows[2], page.slotOf(root, 2));
    expect(visible.auto.str).toBeTrue();
    expect(visible.auto.def).toBeTrue();
    const observed = page.deterministic.observedAt(root, 2);
    expect(observed.observed.str).toBeFalse();
    expect(observed.observed.def).toBeFalse();
    expect(observed.recorded).toBeFalse();
  });

  it('keeps a found candidate through corrections and applies it with conflicts visible', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    const view = page.sectionViews()[0];
    const wrong = STAT_KEYS.find((stat) => view.growth[stat] > 0 && view.growth[stat] < 100
      && view.section.rows[0].marks[stat] === 0)!;
    state.toggleStat(seed().id, seed().rows[0].id, wrong);
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(page.seedFinder.status()).toBe('found');
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.deterministic.rowPrediction(page.sectionViews()[0], 0)!.conflicts).toContain(wrong);
    page.fixMismatchedLevels();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.deterministic.rowPrediction(page.sectionViews()[0], 0)!.conflicts).toEqual([]);
  });

  it('clears cached search work if an earlier entry changes while searching', () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const space = { start: SECRET - 128, end: SECRET + (1 << 18) };
    const { fixture, page } = render(true, 1, { space, runner, scan: { sliceSize: 1 } });
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('searching');
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('stale');
    expect(cacheOf(page.seedFinder).remaining).toEqual([space]);
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    expect(run.calls.mostRecent().args[1]).toEqual({ ranges: [space], candidates: [] });
  });

  it('searches the main timeline after an invalid descendant without including the descendant', async () => {
    const { page } = render(true, 2, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    const branch = () => page.sectionViews().find((view) => view.section.id === branchId)!;
    page.timelineFocusId.set(branchId);
    state.toggleStat(branchId, branch().section.rows[0].id, 'str');
    page.addLevel(branch());
    expect(page.seedFinder.status()).toBe('invalid');
    expect(state.seedMap().seedFound).toBe('ERROR');

    page.timelineFocusId.set(seed().id);
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
  });

  it('includes an ancestor when validating a later timeline', () => {
    const { page } = render(true, 1, smallSearch(SECRET, 1));
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    page.timelineFocusId.set(branchId);
    page.addLevel(branch);
    expect(page.seedFinder.status()).toBe('invalid');
    expect(page.seedFinder.problem()).toContain(`Lv ${page.levelOf(page.sectionViews()[0], 0)} shows 1 stat increase`);
  });

  for (const reload of [false, true]) {
    it(`searches the main timeline after ${reload ? 'loading' : 'finding'} no candidates on a descendant`, async () => {
      const { fixture, page } = render(true, 2, smallSearch(SECRET, 1));
      recordFrom(page, SECRET, 0);
      const branchId = state.addBranch(seed().id, seed().rows[0].id,
        { classId: classId('Diviner'), chance: 100, passed: true })!;
      recordBranchFrom(page, branchId, SECRET, 0);
      const branch = () => page.sectionViews().find((view) => view.section.id === branchId)!;
      const growth = page.rowGrowth(branch(), 0)!;
      const wrong = STAT_KEYS.find((stat) => growth[stat] > 0 && growth[stat] < 100
        && branch().section.rows[0].marks[stat] === 0)!;
      state.toggleStat(branchId, branch().section.rows[0].id, wrong);
      page.timelineFocusId.set(branchId);
      page.addLevel(branch());
      await settle(page.seedFinder);
      expect(page.seedFinder.status()).toBe('none');

      if (reload) {
        const saved = TestBed.inject(SeedSaveStorageService).create('Descendant error',
          TestBed.inject(SeedSerializerService).toDto(state.snapshot()));
        page.requestLoad(saved);
        if (page.pending()) page.confirmPending();
        fixture.detectChanges();
      }
      page.timelineFocusId.set(seed().id);
      recordFrom(page, SECRET, 1);
      page.addLevel(page.sectionViews()[0]);
      await settle(page.seedFinder);
      expect(page.seedFinder.status()).toBe('found');
      expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    });
  }

  it('restarts the candidate scan when switching from a descendant to the main timeline', () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const space = { start: SECRET - 128, end: SECRET + (1 << 16) };
    const { page } = render(true, 2, { space, runner, scan: { sliceSize: 128 } });
    recordFrom(page, SECRET, 0);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    page.timelineFocusId.set(branchId);
    page.addLevel(page.sectionViews().find((view) => view.section.id === branchId)!);
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 2]);

    page.timelineFocusId.set(seed().id);
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    expect(run.calls.count()).toBe(2);
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 1]);
    expect(run.calls.mostRecent().args[1]).toEqual({ ranges: [space], candidates: [] });
  });

  it('reuses cached candidates when a later timeline contains all previously searched events', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { page } = render(true, 1, {
      space: { start: SECRET - (1 << 15), end: SECRET + (1 << 15) },
      runner, scan: { sliceSize: 1 << 12 },
    });
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('ambiguous');
    const cached = cachedCount(page.seedFinder);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    page.timelineFocusId.set(branchId);
    page.addLevel(page.sectionViews().find((view) => view.section.id === branchId)!);
    const work = run.calls.mostRecent().args[1];
    expect(work.ranges).toEqual([]);
    expect(work.candidates.reduce((sum, seeds) => sum + seeds.length, 0)).toBe(cached);
    await settle(page.seedFinder);
  });

  it('limits selective retry and subsequent searches to the focused timeline and ancestors', () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { page } = render(true, 2, {
      space: { start: SECRET - 128, end: SECRET + (1 << 16) }, runner, scan: { sliceSize: 128 },
    });
    recordFrom(page, SECRET, 0);
    recordFrom(page, SECRET, 1);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    state.addLevel(branchId);
    page.timelineFocusId.set(seed().id);
    expect(page.seedFinder.retryLevels().map((level) => level.sectionId)).toEqual([seed().id, seed().id]);
    page.timelineFocusId.set(branchId);
    const selected = page.seedFinder.retryLevels();
    expect(selected.map((level) => level.sectionId)).toEqual([seed().id, branchId]);
    expect(page.seedFinder.retry(selected.map((level) => level.key))).toBeNull();
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 2]);

    page.timelineFocusId.set(seed().id);
    page.addLevel(page.sectionViews()[0]);
    expect(run.calls.mostRecent().args[0].offsets).toEqual([0, 1]);
    expect(page.sectionViews().find((view) => view.section.id === branchId)!.section.rows[0].seedSearchSelectedLevel).toBeTrue();
  });

  it('retains an applied seed when correcting entries on any timeline', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    recordBranchFrom(page, branchId, SECRET, 0);
    page.timelineFocusId.set(seed().id);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);

    const row = () => page.sectionViews().find((view) => view.section.id === branchId)!.section.rows[0];
    state.toggleStat(branchId, row().id, 'cha');
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    state.toggleStat(branchId, row().id, 'cha');
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(state.seedMap().seedPopulated).toBeTrue();
  });

  it('exhausts ambiguous searches and reuses the candidates without rescanning ruled-out seeds', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const space = { start: SECRET - (1 << 15), end: SECRET + (1 << 15) };
    const { page } = render(true, 1, { space, runner, scan: { sliceSize: 1 << 12 } });
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('ambiguous');
    expect(page.seedFinder.progress()).toBe(1);
    expect(page.seedFinder.candidateCount()).toBe(2);
    expect(run.calls.first().args[1]).toEqual({ ranges: [space], candidates: [] });
    expect(cacheOf(page.seedFinder).remaining).toEqual([]);
    const firstCandidates = cachedCount(page.seedFinder);
    expect(firstCandidates).toBeGreaterThan(1);

    for (let row = 1; row < 8 && page.seedFinder.status() !== 'found'; row++) {
      recordFrom(page, SECRET, row);
      page.addLevel(page.sectionViews()[0]);
      await settle(page.seedFinder);
    }
    expect(page.seedFinder.status()).toBe('found');
    expect(page.deterministic.settings().seed).toBeNull();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    // Later passes only re-check the cached candidates, which shrink each time.
    const later = run.calls.all().slice(1).map((call) => call.args[1]);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((work) => work.ranges.length === 0)).toBeTrue();
    expect(later[0].candidates.reduce((sum, seeds) => sum + seeds.length, 0)).toBe(firstCandidates);
    // Once the seed is found, the caches are released.
    expect(cachedCount(page.seedFinder)).toBe(0);
    expect(cacheOf(page.seedFinder).remaining).toEqual([space]);
  });

  it('restarts progress at 0% when a level is added mid-search, re-checking candidates before unscanned seeds', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const size = 1 << 16;
    const { fixture, page, host } = render(true, 1, {
      space: { start: SECRET - 16, end: SECRET - 16 + size },
      runner,
      scan: { sliceSize: 128 },
    });
    const addLevel = () => {
      fixture.detectChanges();
      const button = host.querySelector<HTMLButtonElement>('.timeline-footer button')!;
      expect(button.disabled).toBeFalse();
      button.click();
      fixture.detectChanges();
    };
    const waitForProgress = async (share: number) => {
      for (let wait = 0; wait < 500 && page.seedFinder.progress() < share; wait++) {
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    };
    recordFrom(page, SECRET, 0);
    addLevel();
    await waitForProgress(0.05);
    expect(page.seedFinder.status()).toBe('searching');
    expect(page.seedFinder.progress()).toBeGreaterThanOrEqual(0.05);
    expect(page.seedFinder.progress()).toBeLessThan(1);

    recordFrom(page, SECRET, 1);
    addLevel();
    expect(seed().rows.length).toBe(3);
    expect(page.seedFinder.status()).toBe('searching');
    expect(page.seedFinder.progress()).toBe(0);
    expect(host.querySelector('.seed-search-progress-label')!.textContent).toContain('0%');
    const restarted = run.calls.mostRecent().args[1];
    expect(restarted.candidates.reduce((sum, seeds) => sum + seeds.length, 0)).toBeGreaterThan(0);
    expect(restarted.ranges.reduce((sum, range) => sum + range.end - range.start, 0)).toBeLessThan(size);
    await waitForProgress(0.01);
    expect(page.seedFinder.progress()).toBeGreaterThan(0);

    recordFrom(page, SECRET, 2);
    addLevel();
    expect(seed().rows.length).toBe(4);
    expect(page.seedFinder.progress()).toBe(0);
    await settle(page.seedFinder);

    for (let row = 3; row < 8 && page.seedFinder.status() !== 'found'; row++) {
      recordFrom(page, SECRET, row);
      addLevel();
      await settle(page.seedFinder);
    }
    expect(page.seedFinder.status()).toBe('found');
    expect(page.deterministic.settings().seed).toBeNull();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(cachedCount(page.seedFinder)).toBe(0);
  });

  it('cancels a running search when another map is loaded', async () => {
    const { page } = render(true, 1, {
      space: { start: 0, end: 1 << 20 }, runner: new SeedSearchRunner(null), scan: { sliceSize: 1 },
    });
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const other = storage.create('Other map', serializer.toDto(state.snapshot()));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('searching');
    page.requestLoad(other);
    if (page.pending()) page.confirmPending();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(page.seedFinder.status()).toBe('idle');
    expect(page.deterministic.settings().seed).toBeNull();
    expect(page.needsSeedCheck()).toBeFalse();
  });

  it('searches older uploaded maps and preserves the saved candidate after later edits', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const dto = serializer.toDto(state.snapshot());
    const { seedFound: _, seedPopulated: __, ...older } = dto;
    const saved = storage.create('Old map', older);
    const file = new File([JSON.stringify(saved)], 'old.json', { type: 'application/json' });
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', { value: [file] });
    input.addEventListener('change', (event) => page.onUpload(event));
    input.dispatchEvent(new Event('change'));
    if (page.pending()) page.confirmPending();
    for (let wait = 0; wait < 200 && page.loadedSave()?.id !== saved.id; wait++) await new Promise((resolve) => setTimeout(resolve, 2));
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('found');
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    page.seedFinder.dismissNotice();
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(state.seedMap().seedPopulated).toBeFalse();
    expect(page.needsSeedCheck()).toBeTrue();
    expect(storage.get(saved.id)!.seed.seedFound).toBe(formatSeed(SECRET));
  });

  it('stores no-match errors and restarts after searched data is corrected', async () => {
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET + 1, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('none');
    expect(state.seedMap().seedFound).toBe('ERROR');
    expect(state.seedMap().seedPopulated).toBeFalse();
    expect(page.needsSeedCheck()).toBeFalse();
    fixture.detectChanges();
    expect(host.querySelector('.check-seed')).toBeNull();
    const serializer = TestBed.inject(SeedSerializerService);
    const restored = migrateSave({ version: 2, seed: serializer.toDto(state.snapshot()) });
    expect(restored.seed.seedFound).toBe('ERROR');
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe('');
    expect(page.seedFinder.status()).toBe('stale');
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('searching');
    await settle(page.seedFinder);
  });

  it('offers recorded levels with the first five checked and requires a selection', async () => {
    const { fixture, page, host } = render(true, 7, smallSearch(SECRET, 1));
    for (let row = 0; row < 6; row++) recordFrom(page, SECRET, row);
    state.setSeedSearchState('ERROR', false);
    page.seedFinder.showNoCandidates();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-notice-dialog .button--primary')!.click();
    fixture.detectChanges();
    const boxes = Array.from(host.querySelectorAll<HTMLInputElement>('app-seed-retry-dialog input[type="checkbox"]'));
    expect(boxes.length).toBe(6);
    expect(boxes.map((box) => box.checked)).toEqual([true, true, true, true, true, false]);
    boxes.slice(0, 5).forEach((box) => box.click());
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-retry-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-seed-retry-dialog [role="alert"]')!.textContent).toContain('Select at least one');
    expect(state.seedMap().seedFound).toBe('ERROR');
    boxes[5].click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-seed-retry-dialog .button--primary')!.click();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
  });

  it('keeps selected rows after an unsuccessful retry and shows the character stats reminder', async () => {
    const { fixture, page, host } = render(true, 2, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const view = page.sectionViews()[0];
    const changed = STAT_KEYS.find((stat) => view.growth[stat] > 0 && view.growth[stat] < 100
      && !view.section.rows[0].marks[stat])!;
    state.toggleStat(seed().id, seed().rows[0].id, changed);
    const selected = page.seedFinder.retryLevels()[0];
    expect(page.seedFinder.retry([selected.key])).toBeNull();
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('none');
    expect(page.seedFinder.notice()?.kind).toBe('retry-none');
    expect(host.querySelector('app-seed-notice-dialog')!.textContent).toContain("stats match your in-game character");
    const dto = TestBed.inject(SeedSerializerService).toDto(state.snapshot());
    expect(dto.sections[0].seedSearchSelectedRows).toEqual([0]);
    expect(migrateSave({ version: 2, seed: dto }).seed.sections[0].seedSearchSelectedRows).toEqual([0]);
    expect(() => migrateSave({ version: 2, seed: {
      ...dto, sections: [{ ...dto.sections[0], seedSearchIgnoredRows: [0] }],
    } })).toThrowError();
    page.seedFinder.dismissNotice();
    fixture.detectChanges();
    expect(host.querySelector('.retry-seed')).not.toBeNull();
  });

  it('restores selective evidence after reload and narrows cached candidates with later levels', async () => {
    const runner = new SeedSearchRunner(null);
    const run = spyOn(runner, 'run').and.callThrough();
    const { fixture, page } = render(true, 2, {
      space: { start: SECRET - (1 << 15), end: SECRET + (1 << 15) },
      runner, scan: { sliceSize: 1 << 12 },
    });
    recordFrom(page, SECRET, 0);
    recordFrom(page, SECRET, 1);
    const firstView = page.sectionViews()[0];
    const wrong = STAT_KEYS.find((stat) => firstView.growth[stat] > 0 && firstView.growth[stat] < 100
      && !firstView.section.rows[1].marks[stat])!;
    state.toggleStat(seed().id, seed().rows[1].id, wrong);
    state.addLevel(seed().id);
    state.setSeedSearchState('ERROR', false);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Retry', serializer.toDto(state.snapshot()));
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();

    expect(page.seedFinder.retry([page.seedFinder.retryLevels()[0].key])).toBeNull();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('ambiguous');
    expect(page.seedFinder.notice()?.kind).toBe('ambiguous');
    expect(storage.get(saved.id)!.seed.sections[0].seedSearchSelectedRows).toEqual([0]);
    expect(storage.get(saved.id)!.seed.sections[0].seedSearchIgnoredRows).toEqual([1]);

    page.requestLoad(migrateSave(JSON.parse(JSON.stringify(storage.get(saved.id)!))));
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('ambiguous');
    expect(page.seedFinder.retryLevels().filter((level) => level.selected).map((level) => level.level))
      .toEqual([page.levelOf(page.sectionViews()[0], 0)]);
    page.seedFinder.dismissNotice();
    const cached = cachedCount(page.seedFinder);
    for (let row = 2; row < 9 && page.seedFinder.status() !== 'found'; row++) {
      recordFrom(page, SECRET, row);
      page.addLevel(page.sectionViews()[0]);
      await settle(page.seedFinder);
    }
    expect(page.seedFinder.status()).toBe('found');
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(run.calls.all().some((call) => call.args[1].ranges.length === 0
      && call.args[1].candidates.reduce((sum, seeds) => sum + seeds.length, 0) === cached)).toBeTrue();
    const dto = serializer.toDto(state.snapshot());
    expect(dto.sections[0].seedSearchSelectedRows).toBeUndefined();
    expect(dto.sections[0].seedSearchIgnoredRows).toBeUndefined();
    expect(page.seedFinder.notice()?.kind).toBe('found');
    expect(page.seedFinder.confirmCandidate()).toBeTrue();
  });

  it('excludes exam outcomes from a retry while keeping their slot offsets', async () => {
    const slot = 2;
    const branchSeed = advanceSeedBy(SECRET, slot);
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const branchId = state.addBranch(seed().id, seed().rows[0].id, {
      classId: classId('Gladiator'), chance: 100, passed: false,
    })!;
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    expect(page.slotOf(branch, 0)).toBe(slot);
    const growth = page.rowGrowth(branch, 0)!;
    const result = simulateLevelUp(branchSeed, growth, page.deterministic.roomAt(branch, 0),
      page.deterministic.minimumAt(page.levelOf(branch, 0)), EXPERIMENTAL_RULES);
    STAT_KEYS.forEach((stat) => {
      if (result.finalGains[stat] > 0 && growth[stat] < 100) state.toggleStat(branchId, branch.section.rows[0].id, stat);
    });
    const level = page.seedFinder.retryLevels().find((entry) => entry.sectionId === branchId)!;
    expect(page.seedFinder.retry([level.key])).toBeNull();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(page.deterministic.settings().slot).toBe(0);
    expect(page.seedFinder.confirmCandidate()).toBeTrue();
    fixture.detectChanges();
    expect(page.deterministic.seedAt(slot)).toBe(branchSeed);
    expect(page.sectionViews().every((view) => page.endLevelOf(view) === MAX_LEVEL)).toBeTrue();
  });

  it('removes selective search logs from an unchanged save when a seed is found', async () => {
    const { fixture, page } = render(true, 2, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    recordFrom(page, SECRET, 1);
    state.toggleStat(seed().id, seed().rows[1].id, 'cha');
    state.setSeedSearchState('ERROR', false);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Retry candidate', serializer.toDto(state.snapshot()));
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.seedFinder.retry([page.seedFinder.retryLevels()[0].key])).toBeNull();
    expect(storage.get(saved.id)!.seed.sections[0].seedSearchSelectedRows).toEqual([0]);
    await settle(page.seedFinder);
    const result = storage.get(saved.id)!.seed;
    expect(result.seedFound).toBe(formatSeed(SECRET));
    expect(result.seedPopulated).toBeFalse();
    expect(result.sections[0].seedSearchSelectedRows).toBeUndefined();
    expect(result.sections[0].seedSearchIgnoredRows).toBeUndefined();
    expect(page.seedFinder.notice()?.kind).toBe('found');
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(storage.get(saved.id)!.seed.seedPopulated).toBeTrue();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(MAX_LEVEL);
  });

  it('does not overwrite a saved map with retry results based on unsaved edits', async () => {
    const { fixture, page } = render(true, 2, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    recordFrom(page, SECRET, 1);
    state.setSeedSearchState('ERROR', false);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Unchanged save', serializer.toDto(state.snapshot()));
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    state.toggleStat(seed().id, seed().rows[1].id, 'cha');
    const key = page.seedFinder.retryLevels()[0].key;
    expect(page.seedFinder.retry([key])).toBeNull();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('found');
    expect(storage.get(saved.id)!.seed).toEqual(saved.seed);
  });

  it('records invalid imported entries as ERROR without requiring a manual check', () => {
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET, 1));
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    state.addLevel(seed().id);
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    const { seedFound: _, seedPopulated: __, ...older } = dto;
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Invalid old map', older);
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('invalid');
    expect(state.seedMap().seedFound).toBe('ERROR');
    expect(storage.get(saved.id)!.seed.seedFound).toBe('ERROR');
    expect(page.changeCount()).toBe(0);
    expect(host.querySelector('.check-seed')).toBeNull();
  });

  it('applies a declined candidate despite later mismatches and lets Fix all timelines repair them', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    page.seedFinder.dismissNotice();
    recordFrom(page, SECRET, 1);
    state.toggleStat(seed().id, seed().rows[1].id, 'cha');
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeTrue();
    page.checkSavedSeed();
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(state.seedMap().seedPopulated).toBeTrue();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(MAX_LEVEL);
    expect(page.deterministic.rowPrediction(page.sectionViews()[0], 1)!.conflicts).toContain('cha');
    page.fixMismatchedLevels();
    fixture.detectChanges();
    expect(page.rngFixError()).toBeNull();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.deterministic.rowPrediction(page.sectionViews()[0], 1)!.conflicts).toEqual([]);
  });

  for (const reload of [false, true]) {
    it(`applies a ${reload ? 'saved' : 'newly found'} seed when a later branch has conflicting levels and exams`, async () => {
      const { fixture, page, host } = render(true, 1, smallSearch(SECRET, 1));
      recordFrom(page, SECRET, 0);
      const branchId = state.addBranch(seed().id, seed().rows[0].id, {
        classId: classId('Diviner'), chance: 50, passed: !simulateExam(advanceSeedBy(SECRET, 1), 50).passed,
      })!;
      const branch = () => page.sectionViews()[1];
      const view = branch();
      const growth = page.rowGrowth(view, 0)!;
      const room = page.deterministic.roomAt(view, 0);
      const result = simulateLevelUp(advanceSeedBy(SECRET, page.slotOf(view, 0)), growth, room,
        page.deterministic.minimumAt(page.levelOf(view, 0)), EXPERIMENTAL_RULES);
      for (const stat of STAT_KEYS) {
        if (result.finalGains[stat] > 0 && growth[stat] < 100) {
          state.toggleStat(branchId, view.section.rows[0].id, stat);
        }
      }
      const wrong = STAT_KEYS.find((stat) => result.finalGains[stat] === 0 && growth[stat] < 100 && room[stat] > 0)!;
      expect(wrong).toBeDefined();
      state.toggleStat(branchId, branch().section.rows[0].id, wrong);
      const recorded = { ...branch().section.rows[0].marks };
      page.addLevel(page.sectionViews()[0]);
      await settle(page.seedFinder);
      fixture.detectChanges();
      expect(page.seedFinder.status()).toBe('found');

      const storage = TestBed.inject(SeedSaveStorageService);
      let savedId: string | null = null;
      if (reload) {
        const serializer = TestBed.inject(SeedSerializerService);
        const saved = storage.create('Conflicting branch', serializer.toDto(state.snapshot()));
        savedId = saved.id;
        page.requestLoad(saved);
        if (page.pending()) page.confirmPending();
        fixture.detectChanges();
        expect(page.needsSeedCheck()).toBeTrue();
        page.checkSavedSeed();
        fixture.detectChanges();
      }

      host.querySelector<HTMLButtonElement>('app-seed-notice-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(page.deterministic.settings().seed).toBe(SECRET);
      expect(state.seedMap().seedPopulated).toBeTrue();
      expect(page.sectionViews().every((section) => page.endLevelOf(section) === MAX_LEVEL)).toBeTrue();
      expect(branch().section.rows[0].marks).toEqual(recorded);
      expect(page.deterministic.rowPrediction(branch(), 0)!.conflicts).toContain(wrong);
      expect(page.deterministic.branchExamPrediction(branch())!.conflict).toBeTrue();
      if (savedId) {
        expect(storage.get(savedId)!.seed.seedPopulated).toBeTrue();
        expect(storage.get(savedId)!.seed.rng!.seed).toBe(SECRET);
        expect(page.changeCount()).toBe(0);
      }

      page.fixMismatchedLevels();
      fixture.detectChanges();
      expect(page.rngFixError()).toBeNull();
      expect(page.deterministic.settings().seed).toBe(SECRET);
      expect(page.deterministic.rowPrediction(branch(), 0)!.conflicts).toEqual([]);
      expect(page.deterministic.branchExamPrediction(branch())!.conflict).toBeTrue();
      state.toggleStat(seed().id, seed().rows[0].id, 'cha');
      fixture.detectChanges();
      expect(page.deterministic.settings().seed).toBe(SECRET);
      expect(state.seedMap().seedPopulated).toBeTrue();
    });
  }

  for (const mode of ['new', 'candidate', 'applied'] as const) {
    it(`keeps a ${mode} seed while filling an ancestor of a conflicting branch`, async () => {
      const { fixture, page } = render(true, 2, smallSearch(SECRET, 1));
      recordFrom(page, SECRET, 0);
      const first = state.addBranch(seed().id, seed().rows[0].id, {
        classId: classId('Diviner'), chance: 50, passed: simulateExam(advanceSeedBy(SECRET, 1), 50).passed,
      })!;
      const second = state.addBranch(seed().id, seed().rows[1].id, {
        classId: classId('Soldier'), chance: 50, passed: false,
      })!;
      state.addBranch(seed().id, seed().rows[1].id, {
        classId: classId('Diviner'), chance: 0, passed: false,
      });
      const branch = () => page.sectionViews()[1];
      const badBranch = () => page.sectionViews()[2];
      const growth = page.rowGrowth(branch(), 0)!;
      const result = simulateLevelUp(advanceSeedBy(SECRET, page.slotOf(branch(), 0)), growth,
        page.deterministic.roomAt(branch(), 0), page.deterministic.minimumAt(page.levelOf(branch(), 0)), EXPERIMENTAL_RULES);
      for (const stat of STAT_KEYS) {
        if (result.finalGains[stat] > 0 && growth[stat] < 100) state.toggleStat(first, branch().section.rows[0].id, stat);
      }
      const badGrowth = page.rowGrowth(badBranch(), 0)!;
      const badResult = simulateLevelUp(advanceSeedBy(SECRET, page.slotOf(badBranch(), 0)), badGrowth,
        page.deterministic.roomAt(badBranch(), 0), page.deterministic.minimumAt(page.levelOf(badBranch(), 0)), EXPERIMENTAL_RULES);
      for (const stat of STAT_KEYS) {
        if (badResult.finalGains[stat] > 0 && badGrowth[stat] < 100) state.toggleStat(second, badBranch().section.rows[0].id, stat);
      }
      const wrong = STAT_KEYS.find((stat) => badGrowth[stat] > 0 && badGrowth[stat] < 100)!;
      state.toggleStat(second, badBranch().section.rows[0].id, wrong);
      page.addLevel(branch());
      await settle(page.seedFinder);
      expect(page.seedFinder.status()).toBe('found');
      let savedId: string | null = null;
      if (mode !== 'new') {
        const dto = TestBed.inject(SeedSerializerService).toDto(state.snapshot());
        const saved = TestBed.inject(SeedSaveStorageService).create('Conflicting ancestor', mode === 'applied'
          ? { ...dto, rng: { ...dto.rng!, seed: SECRET }, seedFound: formatSeed(SECRET), seedPopulated: true }
          : dto);
        savedId = saved.id;
        page.requestLoad(saved);
        if (page.pending()) page.confirmPending();
        fixture.detectChanges();
        if (mode === 'candidate') page.checkSavedSeed();
      }
      if (mode !== 'applied') page.confirmFoundSeed();
      fixture.detectChanges();
      fixture.detectChanges();
      expect(page.deterministic.settings().seed).toBe(SECRET);
      expect(page.sectionViews().every((view) => page.endLevelOf(view) === MAX_LEVEL)).toBeTrue();
      expect(badBranch().section.rows[0].predicted).not.toBeTrue();
      expect(page.deterministic.rowPrediction(badBranch(), 0)!.conflicts).toContain(wrong);
      if (savedId) expect(TestBed.inject(SeedSaveStorageService).get(savedId)!.seed.seedPopulated).toBeTrue();
      page.fixMismatchedLevels();
      fixture.detectChanges();
      expect(page.deterministic.settings().seed).toBe(SECRET);
      expect(page.deterministic.rowPrediction(badBranch(), 0)!.conflicts).toEqual([]);
    });
  }

  it('retains an applied seed when Part 3 settings change', async () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    page.confirmFoundSeed();
    fixture.detectChanges();
    expect(state.seedMap().seedPopulated).toBeTrue();
    page.updateDeterministicSettings({ part3Level: 20 });
    fixture.detectChanges();
    expect(state.seedMap().seedFound).toBe(formatSeed(SECRET));
    expect(state.seedMap().seedPopulated).toBeTrue();
    expect(page.deterministic.settings().seed).toBe(SECRET);
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(99);
  });

  it('uses the reached-level class growth gates for seed predictions and selected previews', () => {
    const { fixture, page, host } = render(true, 1);
    state.setStatsLevel(33);
    const id = classId('Charioteer');
    state.addAvailableClass(id);
    state.setClass(seed().id, id);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const unitClass = classes.find((candidate) => candidate.id === id)!;
    const api = TestBed.inject(GrowthDataService);
    const unit = api.withGrowthBonus(api.unitById(unitId('Cai'))!);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Preview character level"]')!;
    for (const level of [34, 35, 44, 45]) {
      const index = level - view.firstLevel;
      const mount = page.rowMount(view, index);
      const growth = levelUpGrowth(unit, unitClass, level, mount.mount, mount.level);
      expect(page.deterministic.rowPrediction(view, index)!.result.effectiveGrowthRates)
        .withContext(`prediction Lv ${level}`).toEqual(growth);
      input.value = String(level);
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      const cells = host.querySelectorAll<HTMLElement>('.summary-table tbody tr:first-child td');
      STAT_KEYS.forEach((stat, statIndex) =>
        expect(cells[statIndex].firstChild!.textContent!.trim()).withContext(`preview Lv ${level} ${stat}`).toBe(String(growth[stat])));
    }
  });

  it('lets the Exam / Reclass action choose a level after a seed is populated', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
      .find((item) => item.textContent!.includes('Exam / Reclass'))!;
    expect(button.disabled).toBeFalse();
    button.click();
    fixture.detectChanges();
    const input = host.querySelector<HTMLInputElement>('app-exam-level-dialog input')!;
    const next = host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="submit"]')!;
    expect(input.min).toBe('2');
    expect(input.max).toBe('99');
    const enter = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    expect(next.disabled).toBeTrue();
    enter('1');
    expect(next.disabled).toBeTrue();
    enter('100');
    expect(next.disabled).toBeTrue();
    enter('10.5');
    expect(next.disabled).toBeTrue();
    enter('2');
    expect(next.disabled).toBeFalse();
    next.click();
    fixture.detectChanges();
    expect(page.examDialog()!.level).toBe(2);
    page.closeExam();
    fixture.detectChanges();
    button.click();
    fixture.detectChanges();
    const laterInput = host.querySelector<HTMLInputElement>('app-exam-level-dialog input')!;
    laterInput.value = '10';
    laterInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    const dialog = page.examDialog()!;
    expect(dialog.level).toBe(10);
    expect(dialog.predictExam).not.toBeNull();
    expect(dialog.afterRowId).toBe(seed().rows[7].id);
    expect(dialog.classGroups.map((group) => group.label)).not.toContain('Advanced');
    page.onExamConfirmed({ classId: classId('Soldier'), chance: 100, passed: true });
    fixture.detectChanges();
    const branch = state.seedMap().sections[1];
    expect(branch.exam!.parentId).toBe(seed().id);
    expect(branch.exam!.afterRowId).toBe(seed().rows[7].id);
    expect(page.deterministic.settings().seed).toBe(SECRET);
  });

  it('lets the class list add an owned class without reclassing on a populated timeline', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    page.sheetExpanded.set(true);
    page.sheetPage.set('classes');
    fixture.detectChanges();
    const originalRows = seed().rows.map((row) => ({ ...row, marks: { ...row.marks } }));
    host.querySelector<HTMLButtonElement>('app-character-detail [aria-label="Gladiator, not owned"]')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog [role="radio"][aria-checked="false"]')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog .button--primary')!.click();
    fixture.detectChanges();

    expect(host.querySelector('app-class-action-dialog')).toBeNull();
    expect(host.querySelector('app-character-detail [aria-label="Gladiator, owned"]')).not.toBeNull();
    expect(state.seedMap().availableClassIds).toContain(classId('Gladiator'));
    expect(seed().rows).toEqual(originalRows);
    expect(state.seedMap().sections.length).toBe(1);
  });

  it('lets the class list add an owned class and reclass on a populated timeline', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    page.sheetExpanded.set(true);
    page.sheetPage.set('classes');
    fixture.detectChanges();
    expect(page.seedLocked()).toBeTrue();
    const originalRows = seed().rows.map((row) => ({ ...row, marks: { ...row.marks } }));
    const icon = host.querySelector<HTMLButtonElement>('app-character-detail [aria-label="Gladiator, not owned"]')!;
    expect(icon.disabled).toBeFalse();
    icon.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog [role="radio"][aria-checked="false"]')!.click();
    fixture.detectChanges();
    const checkbox = host.querySelector<HTMLInputElement>('app-class-action-dialog input[type="checkbox"]')!;
    checkbox.click();
    fixture.detectChanges();
    const level = host.querySelector<HTMLInputElement>('app-class-action-dialog input[type="number"]')!;
    level.value = '10';
    level.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog .button--primary')!.click();
    fixture.detectChanges();

    const branch = page.focusedTimeline()!;
    expect(host.querySelector('app-class-action-dialog')).toBeNull();
    expect(state.seedMap().availableClassIds).toContain(classId('Gladiator'));
    expect(seed().rows).toEqual(originalRows);
    expect(branch.section.exam?.classId).toBe(classId('Gladiator'));
    expect(page.levelOf(branch, 0)).toBe(11);
    expect(page.rowClassId(branch, 0)).toBe(classId('Gladiator'));
    expect(page.deterministic.rowPrediction(branch, 0)).not.toBeNull();
    expect(page.deterministic.settings().seed).toBe(SECRET);
  });

  it('opens the selected class exam from the populated class list', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    page.sheetExpanded.set(true);
    page.sheetPage.set('classes');
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-character-detail [aria-label="Hunter, not owned"]')!.click();
    fixture.detectChanges();
    const level = host.querySelector<HTMLInputElement>('app-class-action-dialog input[type="number"]')!;
    level.value = '10';
    level.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(page.examDialog()?.sheetClassAction?.level).toBe(10);
    expect(page.examDialog()?.initial?.classId).toBe(classId('Hunter'));
    expect(page.examDialog()?.predictExam).not.toBeNull();
    page.onExamConfirmed({ classId: classId('Hunter'), chance: 100, passed: true });
    fixture.detectChanges();
    const branch = page.focusedTimeline()!;
    expect(page.levelOf(branch, 0)).toBe(11);
    expect(page.rowClassId(branch, 0)).toBe(classId('Hunter'));
    expect(seed().rows.some((row) => row.exam?.classId === classId('Hunter'))).toBeFalse();
  });

  for (const mode of ['reclass', 'exam'] as const) {
    it(`recalculates copied recorded levels after an earlier seeded class-list ${mode}`, () => {
      const { fixture, page, host } = render(true, 5);
      for (let index = 0; index < 5; index++) recordFrom(page, SECRET, index);
      const originalRows = seed().rows.map((row) => ({ ...row, marks: { ...row.marks } }));
      if (mode === 'reclass') state.addAvailableClass(classId('Gladiator'));
      page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
      page.sheetExpanded.set(true);
      page.sheetPage.set('classes');
      fixture.detectChanges();

      const name = mode === 'reclass' ? 'Gladiator, owned' : 'Hunter, not owned';
      host.querySelector<HTMLButtonElement>(`app-character-detail [aria-label="${name}"]`)!.click();
      fixture.detectChanges();
      const level = host.querySelector<HTMLInputElement>('app-class-action-dialog input[type="number"]')!;
      level.value = '1';
      level.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-class-action-dialog .button--primary')!.click();
      fixture.detectChanges();
      if (mode === 'exam') {
        page.onExamConfirmed({ classId: classId('Hunter'), chance: 100, passed: true });
        fixture.detectChanges();
      }

      const branch = page.focusedTimeline()!;
      expect(seed().rows.slice(0, originalRows.length)).toEqual(originalRows);
      expect(branch.section.rows.slice(0, originalRows.length).every((row) => row.predicted)).toBeTrue();
      expect(branch.section.rows.slice(0, originalRows.length)
        .some((row, index) => STAT_KEYS.some((stat) => row.marks[stat] !== originalRows[index].marks[stat]))).toBeTrue();
      branch.section.rows.forEach((row, index) => {
        expect(page.deterministic.rowPrediction(branch, index)?.conflicts)
          .withContext(`level ${page.levelOf(branch, index)}`).toEqual([]);
      });
    });
  }

  it('recalculates later levels without copying the original branch event', () => {
    const { fixture, page } = render(true, 5);
    for (let index = 0; index < 5; index++) recordFrom(page, SECRET, index);
    const originalBranchId = state.addBranch(seed().id, seed().rows[2].id,
      { classId: classId('Hunter'), chance: 100, passed: true, reclass: true })!;
    recordBranchFrom(page, originalBranchId, SECRET, 0);
    const original = state.seedMap().sections.find((section) => section.id === originalBranchId)!;
    const originalMarks = { ...original.rows[0].marks };
    state.addAvailableClass(classId('Gladiator'));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    page.timelineFocusId.set(originalBranchId);
    fixture.detectChanges();

    page.openSheetClass(classes.find((item) => item.name === 'Gladiator')!, page.focusedTimeline()!);
    page.confirmSheetClass({ mode: 'reclass', level: 1 });
    fixture.detectChanges();

    const branch = page.focusedTimeline()!;
    expect(branch.section.exam?.classId).toBe(classId('Gladiator'));
    expect(branch.section.exam?.parentId).toBe(seed().id);
    expect(state.seedMap().sections.find((section) => section.id === originalBranchId)!.rows[0].marks).toEqual(originalMarks);
    branch.section.rows.forEach((row, index) => {
      expect(row.predicted).toBeTrue();
      expect(page.deterministic.rowPrediction(branch, index)?.conflicts)
        .withContext(`level ${page.levelOf(branch, index)}`).toEqual([]);
    });
  });

  for (const mode of ['exam', 'reclass'] as const) {
    it(`isolates an earlier seeded class-list ${mode} from later exams and reclasses`, () => {
      const { fixture, page } = render(true, 5);
      state.setInlineExam(seed().id, seed().rows[3].id,
        { classId: classId('Hunter'), chance: 50, passed: true });
      const originalId = state.addBranch(seed().id, seed().rows[3].id,
        { classId: classId('Soldier'), chance: 75, passed: true })!;
      state.addLevel(originalId);
      const original = state.seedMap().sections.find((section) => section.id === originalId)!;
      state.setReclass(originalId, original.rows[0].id, classId('Hunter'));
      state.addAvailableClass(classId('Gladiator'));
      page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
      page.timelineFocusId.set(originalId);
      fixture.detectChanges();
      const before = structuredClone(state.seedMap().sections);

      page.openSheetClass(classes.find((item) => item.name === 'Gladiator')!, page.focusedTimeline()!);
      page.confirmSheetClass({ mode, level: 1 });
      if (mode === 'exam') {
        expect(page.examDialog()?.sheetClassAction?.level).toBe(1);
        page.onExamConfirmed({ classId: classId('Gladiator'), chance: 100, passed: true });
      }
      fixture.detectChanges();

      const fork = page.focusedTimeline()!;
      expect(state.seedMap().sections.slice(0, before.length)).toEqual(before);
      expect(fork.section.exam?.parentId).toBe(seed().id);
      expect(fork.section.exam?.classId).toBe(classId('Gladiator'));
      expect(fork.section.rows.every((row) => !row.exam && row.reclassTo === undefined)).toBeTrue();
      for (let index = 0; index < Math.min(fork.section.rows.length, 8); index++) {
        expect(page.slotOf(fork, index)).toBe(index + (mode === 'exam' ? 1 : 0));
        expect(page.deterministic.rowPrediction(fork, index)!.conflicts).toEqual([]);
      }

      const laterId = state.addBranch(fork.section.id, fork.section.rows[2].id,
        { classId: classId('Hunter'), chance: 60, passed: true })!;
      const later = page.sectionViews().find((view) => view.section.id === laterId)!;
      expect(later.exam!.slot).toBe(page.slotOf(fork, 2) + 1);
      expect(page.slotOf(later, 0)).toBe(later.exam!.slot + 1);
      expect(page.deterministic.branchExamPrediction(later)!.result.seedBefore)
        .toBe(advanceSeedBy(SECRET, later.exam!.slot));
    });
  }

  for (const mode of ['exam', 'reclass'] as const) {
    it(`isolates an earlier ${mode} selected from the Lv 99 Exam / Reclass action`, () => {
      const { fixture, page, host } = render();
      state.addAvailableClass(classId('Gladiator'));
      page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
      fixture.detectChanges();
      const originalId = state.addBranch(seed().id, seed().rows[7].id,
        { classId: classId('Soldier'), chance: 100, passed: true })!;
      page.timelineFocusId.set(originalId);
      fixture.detectChanges();
      expect(page.endLevelOf(page.focusedTimeline()!)).toBe(MAX_LEVEL);
      const before = structuredClone(state.seedMap().sections);

      const action = Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
        .find((button) => button.textContent!.includes('Exam / Reclass'))!;
      action.click();
      fixture.detectChanges();
      const input = host.querySelector<HTMLInputElement>('app-exam-level-dialog input')!;
      input.value = '5';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="submit"]')!.click();
      fixture.detectChanges();
      page.onExamConfirmed({ classId: classId('Gladiator'), chance: 100, passed: true, reclass: mode === 'reclass' });
      fixture.detectChanges();

      const fork = page.focusedTimeline()!;
      expect(state.seedMap().sections.slice(0, before.length)).toEqual(before);
      expect(fork.section.exam?.parentId).toBe(seed().id);
      expect(fork.section.exam?.classId).toBe(classId('Gladiator'));
      expect(page.endLevelOf(fork)).toBe(MAX_LEVEL);
      expect(fork.section.rows.every((row) => !row.exam && row.reclassTo === undefined)).toBeTrue();
      expect(page.slotOf(fork, 0)).toBe(mode === 'exam' ? 4 : 3);
      expect(page.deterministic.rowPrediction(fork, 0)!.conflicts).toEqual([]);
    });
  }

  it('offers the level picker at Lv 99 without a seed and keeps later exams on the original timeline', () => {
    const { fixture, page, host } = render(false, 2);
    state.setStatsLevel(97);
    state.addAvailableClass(classId('Gladiator'));
    state.setInlineExam(seed().id, seed().rows[1].id,
      { classId: classId('Hunter'), chance: 50, passed: true });
    fixture.detectChanges();
    const originalRows = structuredClone(seed().rows);
    const action = Array.from(host.querySelectorAll<HTMLButtonElement>('.page-header-actions button'))
      .find((button) => button.textContent!.includes('Exam / Reclass'))!;
    expect(action.disabled).toBeFalse();
    action.click();
    fixture.detectChanges();
    const input = host.querySelector<HTMLInputElement>('app-exam-level-dialog input')!;
    input.value = '98';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    page.onExamConfirmed({ classId: classId('Gladiator'), chance: 100, passed: true, reclass: true });
    fixture.detectChanges();
    const fork = page.focusedTimeline()!;
    expect(seed().rows).toEqual(originalRows);
    expect(page.endLevelOf(fork)).toBe(MAX_LEVEL);
    expect(fork.section.rows.every((row) => !row.exam && row.reclassTo === undefined)).toBeTrue();
  });

  it('keeps the original starting class when a seeded plan reclasses before its base level', () => {
    const { fixture, page, host } = render();
    state.setStatsLevel(5);
    state.addAvailableClass(classId('Gladiator'));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    page.sheetExpanded.set(true);
    page.sheetPage.set('classes');
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-character-detail [aria-label="Gladiator, owned"]')!.click();
    fixture.detectChanges();
    const level = host.querySelector<HTMLInputElement>('app-class-action-dialog input[type="number"]')!;
    level.value = '4';
    level.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-class-action-dialog .button--primary')!.click();
    fixture.detectChanges();

    const branch = page.focusedTimeline()!;
    expect(seed().classId).toBe(classId('Noble/Commoner'));
    expect(branch.section.exam?.classId).toBe(classId('Gladiator'));
    expect(page.levelOf(branch, 0)).toBe(6);
    expect(page.rowClassId(branch, 0)).toBe(classId('Gladiator'));
    expect(page.deterministic.settings().seed).toBe(SECRET);
  });

  it('chooses levels on the selected branch path, including ancestors and Lv 99', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    state.addAvailableClass(classId('Gladiator'));
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[7].id,
      { classId: classId('Soldier'), chance: 100, passed: true })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    const action = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
      .find((item) => item.textContent!.includes('Exam / Reclass'))!;
    const choose = (level: number) => {
      action().click();
      fixture.detectChanges();
      const input = host.querySelector<HTMLInputElement>('app-exam-level-dialog input')!;
      input.value = String(level);
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-exam-level-dialog button[type="submit"]')!.click();
      fixture.detectChanges();
    };
    choose(5);
    expect(page.examDialog()!.parentId).toBe(seed().id);
    expect(page.examDialog()!.afterRowId).toBe(seed().rows[2].id);
    page.closeExam();
    fixture.detectChanges();
    choose(99);
    const selected = page.sectionViews().find((view) => view.section.id === branchId)!;
    expect(page.examDialog()!.parentId).toBe(branchId);
    expect(page.examDialog()!.level).toBe(99);
    expect(page.examDialog()!.afterRowId).toBe(selected.section.rows.at(-2)!.id);
    page.onExamConfirmed({ classId: classId('Gladiator'), chance: 100, passed: true, reclass: true });
    fixture.detectChanges();
    expect(state.seedMap().sections.at(-1)!.exam).toEqual(jasmine.objectContaining({
      parentId: branchId, afterRowId: selected.section.rows.at(-2)!.id, reclass: true,
    }));
  });

  it('fills every timeline to Lv 99 from a known seed, flags rerolls and never changes recorded marks', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    expect(state.seedMap().rng).toEqual(jasmine.objectContaining({ seed: SECRET, slot: 0, source: 'manual' }));

    const view = page.sectionViews()[0];
    expect(page.endLevelOf(view)).toBe(MAX_LEVEL);
    // The three earlier empty rows stay unrecorded; the empty final row and every later level are predicted.
    expect(seed().rows.map((row) => row.predicted === true).indexOf(true)).toBe(3);
    expect(seed().rows.slice(3).every((row) => row.predicted)).toBeTrue();
    for (let row = 3; row < seed().rows.length; row++) {
      const prediction = page.deterministic.rowPrediction(view, row)!;
      expect(prediction.predicted).toBeTrue();
      expect(prediction.recorded).toBeFalse();
      const growth = page.rowGrowth(view, row)!;
      for (const stat of STAT_KEYS) {
        expect(seed().rows[row].marks[stat] > 0 || growth[stat] >= 100).withContext(`row ${row} ${stat}`).toBe(prediction.result.finalGains[stat] > 0);
      }
    }
    const first = page.deterministic.rowPrediction(view, 0)!;
    expect(first.result.seedBefore).toBe(SECRET);
    expect(page.deterministic.rowPrediction(view, 1)!.result.seedBefore).toBe(advanceSeed(SECRET));

    const badges = () => Array.from(host.querySelectorAll<HTMLElement>('.rng-badge'));
    expect(badges().length).toBe(seed().rows.length);
    expect(badges().every((badge) => badge.classList.contains('rng-badge--match'))).toBeTrue();
    expect(badges().every((badge) => badge.textContent!.trim() === '✓')).toBeTrue();
    expect(host.querySelectorAll('.cell[data-predicted], .cell--predicted').length).toBe(0);

    const candidates = seed().rows.filter((_, row) => {
      const prediction = page.deterministic.rowPrediction(view, row)!;
      return STAT_KEYS.filter((stat) => prediction.result.finalGains[stat] > 0).length <= 2;
    }).length;
    expect(host.querySelectorAll('.reroll-flag').length).toBe(candidates);
    expect(host.querySelector('.cell--reroll, .tgrid-add--reroll')).toBeNull();

    recordPrediction(page, 0);
    fixture.detectChanges();
    expect(badges()[0].classList.contains('rng-badge--match')).toBeTrue();
    expect(badges()[0].textContent!.trim()).toBe('✓');
    const wrong = RNG_STAT_ORDER.find((stat) => first.result.finalGains[stat] === 0)!;
    state.toggleStat(seed().id, seed().rows[0].id, wrong);
    fixture.detectChanges();
    expect(badges()[0].classList.contains('rng-badge--conflict')).toBeTrue();
    expect(seed().rows[0].marks[wrong]).toBe(1);
    expect(host.querySelectorAll<HTMLElement>('.cell')[STAT_KEYS.indexOf(wrong)].classList.contains('cell--conflict')).toBeTrue();

    // Editing a predicted level records it; predictions after it keep following the seed.
    const edited = seed().rows[10];
    const stat = STAT_KEYS.find((key) => page.rowGrowth(view, 10)![key] < 100)!;
    state.toggleStat(seed().id, edited.id, stat);
    fixture.detectChanges();
    expect(seed().rows[10].predicted).toBeUndefined();
    expect(seed().rows[10].marks[stat]).toBe(edited.marks[stat] > 0 ? 0 : 1);
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(MAX_LEVEL);
    expect(page.keepsPredictedLevels(page.sectionViews()[0])).toBeTrue();

    // Clearing the seed removes the trailing predictions, back to the recorded level.
    page.updateDeterministicSettings({ seed: null, slot: 0 });
    fixture.detectChanges();
    expect(seed().rows.length).toBe(11);
    expect(seed().rows[10].predicted).toBeUndefined();
    expect(host.querySelectorAll('.rng-badge').length).toBe(0);
    expect(host.querySelectorAll('.timeline-footer button').length).toBe(2);
  });

  it('recalculates predicted levels when a class changes, without advancing the seed', () => {
    const { fixture, page } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const before = page.deterministic.rowPrediction(page.sectionViews()[0], 5)!;
    state.addAvailableClass(classId('Gladiator'));
    state.setReclass(seed().id, seed().rows[1].id, classId('Gladiator'));
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const after = page.deterministic.rowPrediction(view, 5)!;
    expect(after.result.seedBefore).toBe(before.result.seedBefore);
    expect(after.result.effectiveGrowthRates).not.toEqual(before.result.effectiveGrowthRates);
    const growth = page.rowGrowth(view, 5)!;
    for (const stat of STAT_KEYS) {
      expect(seed().rows[5].marks[stat] > 0 || growth[stat] >= 100).toBe(after.result.finalGains[stat] > 0);
    }
  });

  it('shows predicted Seed RNG rolls for every attempt and exam, retaining estimates before the seed', () => {
    const { fixture, page, host } = render(true, 4);
    state.setInlineExam(seed().id, seed().rows[1].id, { classId: classId('Gladiator'), chance: 50, passed: true });
    page.updateDeterministicSettings({ seed: SECRET, slot: 1 });
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const rows = page.rngSections()[0].rows;
    expect(rows[0].predicted).toBeUndefined();
    const exam = rows[1];
    expect(exam.predicted).toBeTrue();
    const examResult = simulateExam(SECRET, 50);
    expect(exam.rolls[STAT_KEYS.indexOf('str')].text).toBe(`${Math.floor(rollPercent(examResult.roll))}%`);
    expect(exam.rolls.filter((_, index) => STAT_KEYS[index] !== 'str').every((roll) => roll.text === '—')).toBeTrue();

    for (let index = 1; index < view.section.rows.length; index++) {
      const prediction = page.deterministic.rowPrediction(view, index)!;
      const levelRows = rows.filter((row) => row.label === `Lv ${prediction.level}` || row.label.startsWith(`Lv ${prediction.level} (`));
      expect(levelRows.length).toBe(prediction.result.attempts.length);
      levelRows.forEach((row, attemptIndex) => {
        const attempt = prediction.result.attempts[attemptIndex];
        STAT_KEYS.forEach((stat, statIndex) => {
          const roll = attempt.rolls[stat];
          expect(row.rolls[statIndex].text).toBe(roll === undefined ? '—' : `${Math.floor(rollPercent(roll))}%`);
        });
        if (levelRows.length > 1) expect(row.attempt).toBe(attempt.accepted ? 'accepted' : 'discarded');
      });
    }

    page.openRng();
    fixture.detectChanges();
    const dialog = host.querySelector('app-seed-rng-dialog')!;
    const cells = Array.from(dialog.querySelectorAll('.roll'));
    expect(cells.map((cell) => cell.textContent!.trim())).toEqual(rows.flatMap((row) => row.rolls.map((roll) => roll.text)));
    for (const cell of cells) {
      expect(cell.textContent!.trim()).toMatch(/^(—|\?|\d{1,3}%|[≤>]\d+%|\d+-\d+%|x)$/);
    }
  });

  it('flags known levels with zero, one or two increased stats, but not blank or three-stat levels', () => {
    const { fixture, page, host } = render(true, 1);
    const flag = () => host.querySelector('.reroll-flag');
    expect(flag()).toBeNull();
    const row = seed().rows[0];
    for (const [index, stat] of (['str', 'mag', 'spd'] as const).entries()) {
      state.toggleStat(seed().id, row.id, stat);
      fixture.detectChanges();
      expect(!!flag()).withContext(`${index + 1} stats`).toBe(index < 2);
    }

    state.reset();
    state.setUnit(unitId('Cai'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 99));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    expect(host.querySelector('.reroll-flag')?.getAttribute('aria-label')).toContain('at most two stats');
    expect(page.deterministic.rowPrediction(page.sectionViews()[0], 0)!.result.rerollCount).toBe(0);
  });

  for (const selector of ['.tgrid-level--mobile', '.tgrid-level--desktop']) {
    it(`animates the predicted row and positive Final gains together from ${selector}, until scrolling`, () => {
      const { fixture, page, host } = render(true, 2);
      page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
      fixture.detectChanges();
      const prediction = page.deterministic.rowPrediction(page.sectionViews()[0], 1)!;
      const gained = STAT_KEYS.filter((stat) => prediction.result.finalGains[stat] > 0);
      expect(gained.length).toBeGreaterThan(0);
      expect(page.seedLocked()).toBeTrue();
      document.body.appendChild(host);
      try {
        for (const scroller of ['.rng-table-wrap', '.dialog']) {
          host.querySelectorAll<HTMLButtonElement>(selector)[1].click();
          fixture.detectChanges();
          const dialog = host.querySelector<HTMLElement>('app-rng-details-dialog')!;
          const rowGains = Array.from(host.querySelectorAll<HTMLElement>('.cell .stat-bonus--hopping'));
          const finalGains = Array.from(dialog.querySelectorAll<HTMLElement>('td:last-child .stat-bonus--hopping'));
          expect(host.querySelectorAll('.cell--hopping').length).toBe(STAT_KEYS.length);
          expect(rowGains.length).toBe(gained.length);
          expect(finalGains.length).toBe(gained.length);
          expect(dialog.querySelectorAll('td:not(:last-child) .stat-bonus--hopping').length).toBe(0);

          const clock = host.getAnimations().find(
            (animation) => animation instanceof CSSAnimation && animation.animationName === 'gain-hop',
          )!;
          expect(clock).toBeDefined();
          clock.pause();
          clock.currentTime = 300;
          for (const gain of [...rowGains, ...finalGains]) {
            const style = getComputedStyle(gain, '::after');
            const offset = new DOMMatrixReadOnly(style.transform).m42;
            expect(-offset / (parseFloat(style.height) - 1)).toBeCloseTo(0.4, 2);
          }

          dialog.querySelector(scroller)!.dispatchEvent(new Event('scroll'));
          fixture.detectChanges();
          expect(host.querySelectorAll('.stat-bonus--hopping').length).toBe(0);
          expect(host.classList.contains('gain-hop-clock')).toBeFalse();
          expect(dialog.querySelectorAll('.stat-bonus--gain').length).toBe(gained.length);
          dialog.querySelector<HTMLButtonElement>('.dialog-close')!.click();
          fixture.detectChanges();
        }
      } finally {
        host.remove();
      }
    });
  }

  it('exposes mobile level statuses and keeps prediction details available', () => {
    const { fixture, page, host } = render(true, 1);
    const mobileLabel = () => host.querySelector<HTMLElement>('.tgrid-level--mobile')!;
    expect(mobileLabel().classList.contains('tgrid-level--reroll')).toBeFalse();

    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const prediction = page.deterministic.rowPrediction(view, 0)!;
    const growth = page.rowGrowth(view, 0)!;
    const wrong = STAT_KEYS.find((stat) => prediction.result.finalGains[stat] === 0 && growth[stat] < 100)!;
    state.toggleStat(seed().id, seed().rows[0].id, wrong);
    STAT_KEYS.filter((stat) => stat !== wrong && seed().rows[0].marks[stat] > 0 && growth[stat] < 100)
      .forEach((stat) => state.toggleStat(seed().id, seed().rows[0].id, stat));
    fixture.detectChanges();
    expect(mobileLabel().classList.contains('tgrid-level--reroll')).toBeTrue();
    expect(mobileLabel().classList.contains('tgrid-level--conflict')).toBeTrue();
    expect(mobileLabel().getAttribute('aria-label')).toContain('reroll candidate');
    expect(mobileLabel().getAttribute('aria-label')).toContain('differs from the prediction');
    expect(host.querySelectorAll<HTMLElement>('.cell')[STAT_KEYS.indexOf(wrong)].classList.contains('cell--conflict')).toBeTrue();

    mobileLabel().click();
    fixture.detectChanges();
    expect(page.rngDetails()).not.toBeNull();
    const others = STAT_KEYS.filter((stat) => stat !== wrong && growth[stat] < 100).slice(0, 2);
    others.forEach((stat) => state.toggleStat(seed().id, seed().rows[0].id, stat));
    fixture.detectChanges();
    expect(mobileLabel().classList.contains('tgrid-level--reroll')).toBeFalse();
    expect(mobileLabel().classList.contains('tgrid-level--conflict')).toBeTrue();
  });

  it('fixes mismatched levels across timelines without changing exams or matching records', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: classId('Gladiator'), chance: 0, passed: true, reclass: true })!;
    fixture.detectChanges();
    const views = () => page.sectionViews();
    const parent = () => views()[0];
    const branch = () => views().find((view) => view.section.id === branchId)!;

    const matching = seed().rows[3];
    state.setMarks([{ sectionId: seed().id, rowId: matching.id }], 'str', matching.marks.str);
    fixture.detectChanges();
    const matchingMarks = { ...seed().rows[3].marks };
    const makeMismatch = (view: ReturnType<typeof parent>, index: number) => {
      const prediction = page.deterministic.rowPrediction(view, index)!;
      const growth = page.rowGrowth(view, index)!;
      const wrong = STAT_KEYS.find((stat) => prediction.result.finalGains[stat] === 0
        && growth[stat] < 100 && page.statRoomAt(view, index, stat) > 0)!;
      expect(wrong).toBeDefined();
      state.toggleStat(view.section.id, view.section.rows[index].id, wrong);
      fixture.detectChanges();
      expect(page.deterministic.rowPrediction(view, index)!.conflicts.length).toBeGreaterThan(0);
    };
    makeMismatch(parent(), 0);
    makeMismatch(branch(), 0);
    const exam = { ...branch().section.exam! };
    const button = host.querySelector<HTMLButtonElement>('.tgrid-level--desktop[aria-label*="differs from the prediction"]')!;
    button.click();
    fixture.detectChanges();
    expect(host.querySelector('app-rng-details-dialog')!.textContent).toContain('across all timelines');
    host.querySelector<HTMLButtonElement>('app-rng-details-dialog button.button--primary')!.click();
    fixture.detectChanges();
    expect(page.rngFixError()).toBeNull();
    expect(page.rngDetails()).toBeNull();
    expect(seed().rows[0].predicted).toBeTrue();
    expect(branch().section.rows[0].predicted).toBeTrue();
    expect(seed().rows[3].predicted).toBeUndefined();
    expect(seed().rows[3].marks).toEqual(matchingMarks);
    expect(branch().section.exam).toEqual(exam);
    for (const view of views()) {
      view.section.rows.forEach((row, index) => {
        expect(page.deterministic.rowPrediction(view, index)?.conflicts ?? []).withContext(`${view.title} row ${index}`).toEqual([]);
        if (row.predicted) {
          const result = page.deterministic.rowPrediction(view, index)!.result;
          const cells = page.effectiveRow(page.rowGrowth(view, index), row, page.slotOf(view, index));
          STAT_KEYS.forEach((stat) => expect(Math.min(cells.marks[stat], page.statRoomAt(view, index, stat)))
            .withContext(`${view.title} row ${index} ${stat}`).toBe(result.finalGains[stat]));
        }
      });
    }
  });

  it('repairs shared rolls in every timeline and respects stat caps', () => {
    const { fixture, page, host } = render(true, 1);
    state.setStartStat('hp', 99);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0, part3Level: 1 });
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true })!;
    fixture.detectChanges();
    const parent = () => page.sectionViews()[0];
    const branch = () => page.sectionViews().find((view) => view.section.id === branchId)!;
    expect(page.slotOf(parent(), 2)).toBe(page.slotOf(branch(), 0));
    const prediction = page.deterministic.rowPrediction(parent(), 2)!;
    const growth = page.rowGrowth(parent(), 2)!;
    const wrong = STAT_KEYS.find((stat) => prediction.result.finalGains[stat] === 0
      && growth[stat] < 100 && page.statRoomAt(parent(), 2, stat) > 0)!;
    state.setMarks([
      { sectionId: parent().section.id, rowId: parent().section.rows[2].id },
      { sectionId: branch().section.id, rowId: branch().section.rows[0].id },
    ], wrong, 1);
    fixture.detectChanges();
    expect(page.deterministic.rowPrediction(branch(), 0)!.conflicts).toContain(wrong);

    host.querySelector<HTMLButtonElement>('.tgrid-level--desktop[aria-label*="differs from the prediction"]')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-rng-details-dialog button.button--primary')!.click();
    fixture.detectChanges();
    expect(page.rngFixError()).toBeNull();
    expect(seed().rows[2].predicted).toBeTrue();
    expect(branch().section.rows[0].predicted).toBeTrue();
    expect(page.deterministic.rowPrediction(parent(), 2)!.conflicts).toEqual([]);
    expect(page.deterministic.rowPrediction(branch(), 0)!.conflicts).toEqual([]);
    expect(page.deterministic.rowPrediction(parent(), 2)!.result.finalGains.hp).toBe(0);
  });

  it('previews mapped character levels without modifying the timeline', () => {
    const { fixture, page, host } = render(true, 1);
    const selector = () => host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
    const choose = (value: string) => {
      selector().value = value;
      selector().dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    expect(page.summaryMappedLevels(page.sectionViews()[0]).map((entry) => entry.level)).toEqual([1]);
    choose('5');
    expect(host.querySelector('#summary-level-error')!.textContent).toContain('mapped level');
    expect(selector().value).toBe('2');
    choose('1');
    expect(host.querySelector('#summary-level-error')).toBeNull();

    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    state.setInlineExam(seed().id, seed().rows[2].id, { classId: classId('Gladiator'), chance: 100, passed: true });
    fixture.detectChanges();
    expect(page.summaryMappedLevels(page.sectionViews()[0]).length).toBe(99);
    const rowsBefore = JSON.stringify(seed().rows);
    const firstGain = page.deterministic.rowPrediction(page.sectionViews()[0], 0)!.result.finalGains;
    const baseStats = () => Array.from(host.querySelectorAll<HTMLTableCellElement>('.summary-base td'))
      .map((cell) => Number(cell.textContent!.trim()));
    choose('1');
    const starting = baseStats();
    const initialClass = host.querySelector('.summary-class-name')!.textContent!.trim();
    choose('2');
    const afterFirst = baseStats();
    STAT_KEYS.forEach((stat, index) => expect(afterFirst[index] - starting[index]).withContext(stat).toBe(firstGain[stat]));
    choose('3');
    expect(host.querySelector('.summary-class-name')!.textContent!.trim()).not.toBe(initialClass);
    expect(JSON.stringify(seed().rows)).toBe(rowsBefore);
    choose('');
    expect(selector().value).toBe('99');
  });

  it('previews an inline exam and its mount before the level-up without including that level-up', () => {
    const { fixture, page, host } = render(true, 1);
    state.setStatsLevel(8);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 2));
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();

    const atNineBefore = page.summaryMappedLevels(page.sectionViews()[0]).find((entry) => entry.level === 9)!.view;
    const baseBefore = page.endStatsOf(atNineBefore).map((stat) => stat.baseValue!);
    const rider = classes.find((unitClass) => unitClass.name === 'Ornius Rider')!;
    state.setInlineExam(seed().id, seed().rows[1].id, { classId: rider.id, chance: 100, passed: true });
    fixture.detectChanges();
    const mount = page.mountsForClass(rider.id).find((candidate) => candidate.name === 'Wild Ornius')!;
    state.setRowMount(seed().id, seed().rows[1].id, mount.id, 3);
    fixture.detectChanges();
    const rowsBefore = JSON.stringify(seed().rows);

    const selector = host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
    const choose = (level: number) => {
      selector.value = String(level);
      selector.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const displayedBase = () => Array.from(host.querySelectorAll<HTMLTableCellElement>('.summary-base td'))
      .map((cell) => Number(cell.textContent!.trim()));

    choose(8);
    expect(host.querySelector('.summary-class-name')!.textContent).not.toContain('Ornius Rider');
    choose(9);
    expect(host.querySelector('.summary-class-name')!.textContent).toContain('Ornius Rider');
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('Wild Ornius');
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('Bond 3');
    const afterExam = displayedBase();
    STAT_KEYS.forEach((stat, index) =>
      expect(afterExam[index]).withContext(stat).toBe(baseBefore[index]));
    const preview = page.summaryMappedLevels(page.sectionViews()[0]).find((entry) => entry.level === 9)!.view;
    const mountBonuses = mountBonusAt(mount, 3);
    expect(STAT_KEYS.some((stat) => mountBonuses[stat] > 0)).toBeTrue();
    STAT_KEYS.forEach((stat, index) =>
      expect(page.endStatsOf(preview)[index].mountBonus).withContext(stat).toBe(mountBonuses[stat]));
    expect(Array.from(host.querySelectorAll<HTMLTableCellElement>('.summary-growth td'))
      .map((cell) => cell.firstChild!.textContent!.trim()))
      .toEqual(STAT_KEYS.map((stat) => String(page.rowGrowth(page.sectionViews()[0], 1)![stat])));
    expect(host.textContent).toContain('Exam at Lv 9: Ornius Rider');

    const levelTenGains = page.deterministic.rowPrediction(page.sectionViews()[0], 1)!.result.finalGains;
    choose(10);
    STAT_KEYS.forEach((stat, index) =>
      expect(displayedBase()[index] - afterExam[index]).withContext(stat).toBe(levelTenGains[stat]));
    expect(JSON.stringify(seed().rows)).toBe(rowsBefore);

    choose(9);
    host.querySelector<HTMLButtonElement>('.summary-identity .companion-button')!.click();
    fixture.detectChanges();
    expect(host.querySelector('#mount-dialog-title')!.textContent).toContain('Lv 9');
    const white = page.mountsForClass(rider.id).find((candidate) => candidate.name === 'White Ornius')!;
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .find((element) => element.nativeElement.closest('app-mount-dialog'))!.componentInstance as SearchableSelectComponent;
    picker.valueChange.emit(white.id);
    fixture.detectChanges();
    expect(seed().rows[1].mount?.mountId).toBe(white.id);
    expect(seed().rows.at(-1)!.mount).toBeUndefined();
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('White Ornius');
    const bond = host.querySelector<HTMLSelectElement>('app-mount-dialog select[aria-label="Bond Level"]')!;
    bond.value = '2';
    bond.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(seed().rows[1].mount?.mountLevel).toBe(2);
  });

  it('keeps starting mounts read-only while allowing branch mount edits', () => {
    const { fixture, page, host } = render(true, 1);
    const riderId = classId('Ornius Rider');
    state.addAvailableClass(riderId);
    state.setClass(seed().id, riderId);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const wild = page.mountsForClass(riderId).find((candidate) => candidate.name === 'Wild Ornius')!;
    const white = page.mountsForClass(riderId).find((candidate) => candidate.name === 'White Ornius')!;
    const choose = (level: number) => {
      const selector = host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
      selector.value = String(level);
      selector.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const setMount = (mountId: number) => {
      host.querySelector<HTMLButtonElement>('.summary-identity .companion-button')!.click();
      fixture.detectChanges();
      const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
        .find((element) => element.nativeElement.closest('app-mount-dialog'))!.componentInstance as SearchableSelectComponent;
      picker.valueChange.emit(mountId);
      fixture.detectChanges();
    };
    choose(1);
    setMount(wild.id);
    expect(host.querySelector('#mount-dialog-title')!.textContent).toContain('Lv 1');
    expect(seed().mountId).toBeNull();
    expect(seed().rows[0].mount).toBeUndefined();
    page.sheetMountTarget.set(null);

    const branchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: classId('Gladiator'), chance: 100, passed: true })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    choose(2);
    setMount(white.id);
    expect(host.querySelector('#mount-dialog-title')!.textContent).toContain('Lv 2');
    expect(host.querySelector('app-mount-dialog')!.textContent).toContain('timelines that share this level');
    expect(seed().rows[0].mount?.mountId).toBe(white.id);
    expect(state.seedMap().sections.find((section) => section.id === branchId)!.rows[0].mount).toBeUndefined();
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('White Ornius');
  });

  it('resets an unfinished search when a mount changes on an unsearched level', () => {
    const { fixture, page } = render(true, 1, smallSearch(SECRET, 16));
    const riderId = classId('Ornius Rider');
    page.onClassChange(page.sectionViews()[0], riderId);
    fixture.detectChanges();
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    page.addLevel(page.sectionViews()[0]);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('invalid');
    expect(state.seedMap().seedFound).toBe('ERROR');

    const view = page.sectionViews()[0];
    const mount = page.mountsForClass(riderId).find((candidate) => candidate.name === 'White Ornius')!;
    page.onRowMountChange(view, 1, mount.id);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('stale');
    expect(state.seedMap().seedFound).toBe('');
    expect(seed().rows[1].mount?.mountId).toBe(mount.id);
  });

  it('previews a branch exam at the preceding level and keeps the old class when it fails', () => {
    const { fixture, page, host } = render(true, 1);
    state.setStatsLevel(8);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Ornius Rider'), chance: 50, passed: true })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    const branchRow = state.seedMap().sections.find((section) => section.id === branchId)!.rows[0];
    const mount = page.mountsForClass(classId('Ornius Rider')).find((candidate) => candidate.name === 'Wild Ornius')!;
    state.setRowMount(branchId, branchRow.id, mount.id, 3);
    fixture.detectChanges();
    const selector = host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
    selector.value = '9';
    selector.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(host.querySelector('.summary-class-name')!.textContent).toContain('Ornius Rider');
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('Wild Ornius');
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('Bond 3');
    expect(host.textContent).toContain('At Lv 9; uses the Lv 10 roll');
    host.querySelector<HTMLButtonElement>('.summary-identity .companion-button')!.click();
    fixture.detectChanges();
    expect(host.querySelector('#mount-dialog-title')!.textContent).toContain('Lv 9');
    const white = page.mountsForClass(classId('Ornius Rider')).find((candidate) => candidate.name === 'White Ornius')!;
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .find((element) => element.nativeElement.closest('app-mount-dialog'))!.componentInstance as SearchableSelectComponent;
    picker.valueChange.emit(white.id);
    fixture.detectChanges();
    expect(state.seedMap().sections.find((section) => section.id === branchId)!.rows[0].mount?.mountId).toBe(white.id);
    expect(host.querySelector('.summary-companion-name')!.textContent).toContain('White Ornius');
    page.sheetMountTarget.set(null);

    state.updateExam(branchId, { classId: classId('Ornius Rider'), chance: 50, passed: false });
    fixture.detectChanges();
    expect(host.querySelector('.summary-class-name')!.textContent).not.toContain('Ornius Rider');
  });

  it('previews an ancestor level on the selected branch', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: classId('Gladiator'), chance: 0, passed: true, reclass: true })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    const selector = host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
    selector.value = '2';
    selector.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(selector.value).toBe('2');
    const parent = page.sectionViews()[0];
    expect(host.querySelector('.summary-class-name')!.textContent!.trim()).toBe(page.summaryProfile({
      ...parent, section: { ...parent.section, rows: parent.section.rows.slice(0, 1) },
    }).className);
    expect(page.focusedTimeline()!.section.id).toBe(branchId);
  });

  it('shows growth rates for the previewed level and branch, including level 99', () => {
    const { fixture, page, host } = render(true, 1);
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const branchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: classId('Gladiator'), chance: 0, passed: true, reclass: true })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    const selector = host.querySelector<HTMLInputElement>('[aria-label="Preview character level"]')!;
    const check = (level: number, viewIndex: number, rowIndex: number) => {
      selector.value = String(level);
      selector.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      const displayed = Array.from(host.querySelectorAll<HTMLTableCellElement>('.summary-growth td'))
        .map((cell) => cell.firstChild!.textContent!.trim());
      const growth = page.rowGrowth(page.sectionViews()[viewIndex], rowIndex)!;
      expect(displayed).toEqual(STAT_KEYS.map((stat) => String(growth[stat])));
    };
    check(2, 0, 0);
    check(4, 1, 0);
    check(99, 1, 95);
  });

  it('gates Master and Divine exams at Part 3 while retaining the other level gates', () => {
    const { fixture, page } = render(true, 1);
    TestBed.inject(SpoilerService).setAllHidden(false);
    state.setStatsLevel(19);
    fixture.detectChanges();
    const groupsAt = () => {
      page.openBranchAt(page.sectionViews()[0], 0);
      return page.examDialog()!.classGroups;
    };
    const names = () => groupsAt().flatMap((group) => group.items.map((item) => item.name));
    expect(groupsAt().map((group) => group.label)).not.toContain('Master');
    expect(groupsAt().map((group) => group.label)).not.toContain('Divine');
    expect(names()).not.toContain('Warrior');
    expect(page.floorSuggestionsAt(page.sectionViews()[0], 0).map((entry) => entry.name)).not.toContain('Swordmaster');
    page.updateDeterministicSettings({ part3Level: 20 });
    expect(groupsAt().map((group) => group.label)).toContain('Master');
    expect(groupsAt().map((group) => group.label)).toContain('Divine');
    expect(names()).not.toContain('Warrior');
    expect(page.floorSuggestionsAt(page.sectionViews()[0], 0).map((entry) => entry.name)).toContain('Swordmaster');
    expect(page.floorSuggestionsAt(page.sectionViews()[0], 0).map((entry) => entry.name)).not.toContain('Warrior');
    page.updateDeterministicSettings({ part3Level: 21 });
    expect(groupsAt().map((group) => group.label)).not.toContain('Master');
    expect(groupsAt().map((group) => group.label)).not.toContain('Divine');
    page.betaView.set(false);
    expect(groupsAt().map((group) => group.label)).toContain('Divine');
    expect(groupsAt().map((group) => group.label)).not.toContain('Master');
    state.setStatsLevel(39);
    expect(groupsAt().map((group) => group.label)).toContain('Master');
  });

  it('gates Dancer at Part 3 except for Leda, including floor suggestions', () => {
    const { fixture, page } = render(true, 1);
    state.setClass(seed().id, classId('Noble/Commoner'));
    state.setStartStat('def', 0);
    fixture.detectChanges();
    const names = () => {
      page.openBranchAt(page.sectionViews()[0], 0);
      return page.examDialog()!.classGroups.flatMap((group) => group.items.map((item) => item.name));
    };
    const suggestions = () => page.floorSuggestionsAt(page.sectionViews()[0], 0).map((entry) => entry.name);
    expect(names()).not.toContain('Dancer');
    expect(suggestions()).not.toContain('Dancer');
    page.updateDeterministicSettings({ part3Level: 20 });
    expect(names()).not.toContain('Dancer');
    state.setStatsLevel(19);
    expect(names()).toContain('Dancer');
    expect(suggestions()).toContain('Dancer');
    state.setStatsLevel(18);
    expect(names()).not.toContain('Dancer');

    state.setUnit(unitId('Leda'));
    state.setClass(seed().id, classId('Noble/Commoner'));
    state.setStartStat('def', 0);
    state.setStatsLevel(1);
    page.updateDeterministicSettings({ part3Level: null });
    expect(names()).toContain('Dancer');
    expect(suggestions()).not.toContain('Dancer');
    state.setStatsLevel(98);
    expect(names()).toContain('Dancer');

    state.setUnit(unitId('Cai'));
    state.setClass(seed().id, classId('Noble/Commoner'));
    state.setStatsLevel(1);
    page.betaView.set(false);
    expect(names()).toContain('Dancer');
  });

  it('sets guaranteed inline exams to 100% and prevents changing them to a failure', () => {
    const { page } = render(true, 1);
    state.addExamLevel(seed().id, { classId: classId('Hunter'), chance: 20, passed: false });
    const view = () => page.sectionViews()[0];
    const row = () => seed().rows.at(-1)!;
    for (const name of ['Dancer', 'The Blade']) {
      page.onInlineExamClass(view(), row(), classId(name));
      expect(row().exam).toEqual(jasmine.objectContaining({ classId: classId(name), chance: 100, passed: true }));
      const input = document.createElement('input');
      input.value = '30';
      page.onInlineExamChance(view(), row(), { target: input } as unknown as Event);
      page.onInlineExamPassed(view(), row(), false);
      expect(input.value).toBe('100');
      expect(row().exam).toEqual(jasmine.objectContaining({ chance: 100, passed: true }));
    }
  });

  it('suggests eligible floor increases before each level and shows the comparison in the exam dialog', () => {
    const { fixture, page, host } = render(true, 3);
    state.setClass(seed().id, classId('Noble/Commoner'));
    state.setStatsLevel(4);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 50));
    state.setStartStat('def', 2);
    state.setStartStat('res', 4);
    state.toggleStat(seed().id, seed().rows[1].id, 'def');
    state.toggleStat(seed().id, seed().rows[2].id, 'def');
    fixture.detectChanges();
    const suggestions = (row: number) => page.floorSuggestionsAt(page.sectionViews()[0], row);
    const defNames = (row: number) => suggestions(row).filter((entry) => entry.boosts.def > 0).map((entry) => entry.name);
    for (const name of ['Gladiator', 'Hunter', 'Soldier']) expect(defNames(0)).toContain(name);
    expect(defNames(0)).not.toContain('Ornius Rider');
    expect(defNames(2)).toContain('Soldier');
    expect(defNames(2)).not.toContain('Gladiator');
    expect(defNames(2)).not.toContain('Hunter');
    expect(defNames(2)).not.toContain('Ornius Rider');
    expect(suggestions(0).find((entry) => entry.name === 'Soldier')!.boosts.def).toBe(3);
    expect(suggestions(0).find((entry) => entry.name === 'Diviner')!.boosts.res).toBe(1);
    expect(suggestions(2).find((entry) => entry.name === 'Soldier')!.boosts.def).toBe(2);
    const laterBranchId = state.addBranch(seed().id, seed().rows[1].id,
      { classId: classId('Soldier'), chance: 100, passed: true })!;
    const laterBranch = page.sectionViews().find((view) => view.section.id === laterBranchId)!;
    expect(page.examBoostOf(laterBranch).def).toBe(2);
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Soldier'), chance: 100, passed: true })!;
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    expect(page.examBoostOf(branch).def).toBe(3);
    expect(page.floorSuggestionsAt(branch, 0).filter((entry) => entry.boosts.def > 0).map((entry) => entry.name))
      .not.toContain('Gladiator');
    fixture.detectChanges();

    const button = host.querySelector<HTMLButtonElement>('.tgrid-add[aria-label^="Branch for Lv 5 Growth"]')!;
    expect(button.textContent!.trim()).toBe('!');
    button.click();
    fixture.detectChanges();
    expect(host.querySelector('#exam-title')!.textContent).toContain('Branch for Lv 5 Growth');
    expect(host.querySelector('app-exam-dialog .dialog-context')).toBeNull();
    expect(host.querySelector('.floor-notice')!.textContent).toContain('Class Floors bonus detected');
    host.querySelector<HTMLButtonElement>('.floor-notice button')!.click();
    fixture.detectChanges();
    const table = host.querySelector('.floor-table')!;
    expect(table.querySelector('thead')!.textContent).toContain('Def');
    expect(table.querySelector('thead')!.textContent).toContain('Res');
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    expect(rows.find((row) => row.textContent!.includes('Soldier'))!.textContent).toContain('+3');
    expect(rows.find((row) => row.textContent!.includes('Diviner'))!.textContent).toContain('+1');
    const soldier = rows.find((row) => row.textContent!.includes('Soldier'))!.querySelector<HTMLButtonElement>('button')!;
    soldier.click();
    fixture.detectChanges();
    expect(host.querySelector('.floor-popover')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('app-exam-dialog input[aria-label="Exam class"]')!.value).toBe('Soldier');
    const chance = host.querySelector<HTMLInputElement>('app-exam-dialog input[aria-label="Pass chance"]')!;
    chance.value = '100';
    chance.dispatchEvent(new Event('input'));
    host.querySelector<HTMLButtonElement>('app-exam-dialog .outcome-option--pass')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-exam-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(state.seedMap().sections.some((section) => section.exam?.classId === classId('Soldier')
      && section.exam.afterRowId === null)).toBeTrue();
  });

  it('includes a floor bonus that the current level-up would otherwise conceal', () => {
    const { fixture, page } = render(true, 1);
    state.setClass(seed().id, classId('Noble/Commoner'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 50));
    state.setStartStat('def', 4);
    state.toggleStat(seed().id, seed().rows[0].id, 'def');
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    expect(page.floorSuggestionsAt(view, 0).find((entry) => entry.name === 'Soldier')!.boosts.def).toBe(1);
    const branchId = state.addBranch(seed().id, null, { classId: classId('Soldier'), chance: 100, passed: true })!;
    const branch = page.sectionViews().find((candidate) => candidate.section.id === branchId)!;
    expect(page.examBoostOf(branch).def).toBe(1);
  });

  it('keeps the plus button when no eligible class raises a floor', () => {
    const { fixture, page, host } = render(true, 1);
    state.setClass(seed().id, classId('Noble/Commoner'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 99));
    fixture.detectChanges();
    expect(page.floorSuggestionsAt(page.sectionViews()[0], 0)).toEqual([]);
    expect(host.querySelector('.tgrid-add')!.textContent!.trim()).toBe('+');
  });

  it('advances one slot per exam, predicts exam results and populates new branches from the seed', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    state.setInlineExam(seed().id, seed().rows[2].id, { classId: classId('Gladiator'), chance: 55, passed: true });
    const branchId = state.addBranch(seed().id, seed().rows[1].id, { classId: classId('Gladiator'), chance: 40, passed: false })!;
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const inline = page.deterministic.inlineExamPrediction(view, 2)!;
    expect(inline.slot).toBe(2);
    expect(inline.result.seedBefore).toBe(advanceSeedBy(SECRET, 2));
    expect(inline.result.passed).toBe(simulateExam(advanceSeedBy(SECRET, 2), 55).passed);
    expect(inline.conflict).toBe(!inline.result.passed);
    expect(page.deterministic.rowPrediction(view, 2)!.result.seedBefore).toBe(advanceSeedBy(SECRET, 3));

    const branch = page.sectionViews().find((candidate) => candidate.section.id === branchId)!;
    expect(page.endLevelOf(branch)).toBe(MAX_LEVEL);
    expect(branch.section.rows.every((row) => row.predicted)).toBeTrue();
    const exam = page.deterministic.branchExamPrediction(branch)!;
    expect(exam.slot).toBe(2);
    expect(exam.result.seedBefore).toBe(advanceSeedBy(SECRET, 2));
    expect(page.deterministic.rowPrediction(branch, 0)!.result.seedBefore).toBe(advanceSeedBy(SECRET, 3));
    expect(page.deterministic.eventsOf(branch).slice(0, 4).map((event) => [event.slot, event.kind]))
      .toEqual([[0, 'level'], [1, 'level'], [2, 'exam'], [3, 'level']]);

    page.timelineFocusId.set(seed().id);
    fixture.detectChanges();
    const info = host.querySelector<HTMLButtonElement>('.tgrid-note .tgrid-event')!;
    const tooltip = info.querySelector<HTMLElement>('app-stat-tooltip')!;
    expect(tooltip.textContent).toContain('Exam at Lv 3: Gladiator');
    expect(getComputedStyle(tooltip).visibility).toBe('hidden');
    info.click();
    fixture.detectChanges();
    expect(getComputedStyle(tooltip).visibility).toBe('visible');
    expect(tooltip.textContent).not.toContain('Predicted');
    expect(host.querySelector('.rng-exam')).toBeNull();
  });

  it('selects the predicted exam result from the success rate entered', () => {
    const { fixture, page, host } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 0 });
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    page.openBranchAt(view, 2);
    fixture.detectChanges();
    const chance = host.querySelector<HTMLInputElement>('app-exam-dialog input[aria-label="Pass chance"]')!;
    const selected = () => host.querySelector('app-exam-dialog .outcome-option--selected')?.textContent!.trim();
    for (const rate of [5, 50, 95]) {
      chance.value = String(rate);
      chance.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const expected = simulateExam(advanceSeedBy(SECRET, 2), rate).passed;
      expect(selected()).withContext(`${rate}%`).toBe(expected ? 'Pass' : 'Fail');
      expect(host.querySelector('app-exam-dialog .known')!.textContent).toContain(expected ? 'Pass' : 'Fail');
    }
    // Choosing an outcome replaces the chance with its default.
    const choosePass = !simulateExam(advanceSeedBy(SECRET, 2), 95).passed;
    host.querySelector<HTMLButtonElement>(`app-exam-dialog .outcome-option--${choosePass ? 'pass' : 'fail'}`)!.click();
    fixture.detectChanges();
    expect(chance.value).toBe(choosePass ? '100' : '1');
    expect(selected()).toBe(choosePass ? 'Pass' : 'Fail');
    page.closeExam();

    // Predicted rows are not recorded data, so they never pin a known Str roll that would override the seed.
    page.openBranchAt(page.sectionViews()[0], 30);
    fixture.detectChanges();
    const later = host.querySelector<HTMLInputElement>('app-exam-dialog input[aria-label="Pass chance"]')!;
    later.value = '50';
    later.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const examSlot = page.slotOf(page.sectionViews()[0], 29) + 1;
    const examRoll = simulateExam(advanceSeedBy(SECRET, examSlot), 50).roll;
    expect(host.querySelector('app-exam-dialog .known')!.textContent)
      .toContain(`Predicted exam roll: ${String(Math.floor(rollPercent(examRoll))).padStart(2, '0')}%`);
    expect(selected()).toBe(simulateExam(advanceSeedBy(SECRET, examSlot), 50).passed ? 'Pass' : 'Fail');
    page.closeExam();

    state.setInlineExam(seed().id, seed().rows[2].id, { classId: classId('Gladiator'), chance: 55, passed: true });
    const row = seed().rows[2];
    for (const rate of [1, 99]) {
      page.onInlineExamChance(page.sectionViews()[0], row, { target: { value: String(rate) } } as unknown as Event);
      expect(seed().rows[2].exam!.chance).toBe(rate);
      expect(seed().rows[2].exam!.passed).toBe(simulateExam(advanceSeedBy(SECRET, 2), rate).passed);
    }
  });

  it('offers Part 3 level entry when unset and restores the button when cleared', async () => {
    const { fixture, page, host } = render();
    expect(page.deterministic.minimumAt(10)).toBe(2);
    const part3 = host.querySelector<HTMLElement>('.part3-level')!;
    expect(part3.textContent).toContain('Part 3:');
    expect(part3.querySelector('input')).toBeNull();
    part3.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = host.querySelector<HTMLInputElement>('[aria-label="Seed setup"] input[aria-label="Part 3 begins at level"]')!;
    expect(document.activeElement).toBe(input);
    input.value = '20';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(part3.textContent).toContain('Lv');
    expect(page.deterministic.minimumAt(19)).toBe(2);
    expect(page.deterministic.minimumAt(20)).toBe(0);
    page.updateDeterministicSettings({ minimumBeforePart3: 3, minimumFromPart3: 1 });
    expect(page.deterministic.minimumAt(19)).toBe(2);
    expect(page.deterministic.minimumAt(20)).toBe(0);
    input.value = '100';
    input.dispatchEvent(new Event('change'));
    expect(input.value).toBe('20');
    input.value = '';
    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(page.deterministic.settings().part3Level).toBeNull();
    expect(part3.querySelector('input')).toBeNull();
    expect(part3.querySelector('button')!.textContent).toContain('+Set Lv');
  });

  it('saves and restores the seed and predicted levels with the map, and keeps older saves loading', () => {
    const { fixture, page } = render();
    page.updateDeterministicSettings({ seed: SECRET, slot: 2, part3Level: 30, source: 'search' });
    fixture.detectChanges();
    const predicted = seed().rows.flatMap((row, index) => (row.predicted ? [index] : []));
    expect(predicted.length).toBeGreaterThan(0);
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    expect(dto.sections[0].predictedRows).toEqual(predicted);
    expect(dto.seedFound).toBe(formatSeed(SECRET));
    expect(dto.seedPopulated).toBeTrue();
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: dto })));
    state.reset();
    expect(state.seedMap().rng).toBeUndefined();
    state.restore(serializer.fromDto(loaded.seed), null);
    expect(state.seedMap().rng).toEqual({ seed: SECRET, slot: 2, part3Level: 30, source: 'search' });
    expect(seed().rows.flatMap((row, index) => (row.predicted ? [index] : []))).toEqual(predicted);
    const { rng: _, seedFound: __, seedPopulated: ___, ...older } = dto;
    const olderSections = older.sections.map(({ predictedRows: __, ...section }) => section);
    const migrated = migrateSave({ version: 2, seed: { ...older, sections: olderSections } }).seed;
    expect(migrated.rng).toBeUndefined();
    expect(migrated.seedFound).toBe('');
    expect(migrated.seedPopulated).toBeFalse();
    expect(migrated.sections[0].predictedRows).toBeUndefined();
    const { seedFound: _found, seedPopulated: _populated, ...oldSeeded } = dto;
    const migratedSeeded = migrateSave({ version: 2, seed: oldSeeded }).seed;
    expect(migratedSeeded.seedFound).toBe(formatSeed(SECRET));
    expect(migratedSeeded.seedPopulated).toBeTrue();
    for (const fields of [
      { seedFound: 'not-a-seed', seedPopulated: false },
      { seedFound: 'ERROR', seedPopulated: true },
      { seedFound: formatSeed(SECRET + 1), seedPopulated: true },
      { seedFound: '', seedPopulated: false },
    ]) {
      expect(() => migrateSave({ version: 2, seed: { ...dto, ...fields } })).toThrowError(/seed search state/);
    }
    for (const rng of [{ ...dto.rng, seed: -1 }, { ...dto.rng, seed: 2 ** 32 }, { ...dto.rng, source: 'guess' }, { ...dto.rng, part3Level: 0 }]) {
      expect(() => migrateSave({ version: 2, seed: { ...dto, rng } })).toThrowError();
    }
    expect(() => migrateSave({ version: 2, seed: { ...dto, sections: [{ ...dto.sections[0], predictedRows: 3 }] } })).toThrowError();
  });

  it('finds the seed automatically as levels are added, then fills the map and announces it', async () => {
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET - (1 << 15), 1 << 16));
    const finder = page.seedFinder!;
    let sawProgress = false;
    for (let row = 0; row < 8 && finder.status() !== 'found'; row++) {
      recordFrom(page, SECRET, row);
      page.addLevel(page.sectionViews()[0]);
      fixture.detectChanges();
      expect(['searching', 'ambiguous', 'found']).withContext(`after Lv ${page.levelOf(page.sectionViews()[0], row)}`).toContain(finder.status());
      if (finder.status() === 'searching') {
        sawProgress ||= host.querySelector('.seed-search-progress') !== null;
        await settle(finder);
        fixture.detectChanges();
      }
      if (finder.status() === 'ambiguous') {
        expect(finder.candidateCount()).toBeGreaterThanOrEqual(2);
        expect(host.querySelector('.seed-search-progress')).toBeNull();
      }
    }
    expect(sawProgress).toBeTrue();
    expect(finder.status()).toBe('found');
    expect(finder.progress()).toBe(1);
    expect(state.seedMap().rng).toEqual(jasmine.objectContaining({ seed: null, slot: 0, source: 'search' }));
    fixture.detectChanges();
    const notice = host.querySelector<HTMLElement>('app-seed-notice-dialog')!;
    expect(notice.textContent).toContain('Seed found');
    expect(notice.textContent).toContain(formatSeed(SECRET));
    notice.querySelector<HTMLButtonElement>('.button--primary')!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-seed-notice-dialog')).toBeNull();
    expect(state.seedMap().rng!.seed).toBe(SECRET);
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(MAX_LEVEL);
    expect(host.querySelectorAll('.rng-badge--conflict').length).toBe(0);
  });

  it('validates entries, reports no candidates, and clears its cache when an earlier level changes', async () => {
    // The true seed lies outside the searched range, so the search must end without a candidate.
    const { fixture, page, host } = render(true, 1, smallSearch(SECRET + 1, 1 << 12));
    const finder = page.seedFinder!;
    const view = () => page.sectionViews()[0];
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    page.addLevel(view());
    fixture.detectChanges();
    expect(finder.status()).toBe('invalid');
    expect(finder.problem()).toContain(`Lv ${page.levelOf(view(), 0)} shows 1 stat increase`);
    expect(host.querySelector('[aria-label="Seed setup"] [role="status"]')!.textContent).toContain('shows 1 stat increase');
    expect(host.querySelector('.seed-search-progress')).toBeNull();

    // Fixing the earlier level clears the cache; the search runs at the next added level.
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    recordFrom(page, SECRET, 0);
    fixture.detectChanges();
    expect(finder.status()).toBe('stale');
    for (let row = 1; row < 10 && finder.status() !== 'none'; row++) {
      recordFrom(page, SECRET, row);
      page.addLevel(view());
      fixture.detectChanges();
      await settle(finder);
      fixture.detectChanges();
    }
    expect(finder.status()).toBe('none');
    expect(host.querySelector('app-seed-notice-dialog')!.textContent).toContain('No candidates found');
    // A finished search releases its caches.
    expect(cachedCount(finder)).toBe(0);
    expect(cacheOf(finder).remaining).toEqual([{ start: SECRET + 1, end: SECRET + 1 + (1 << 12) }]);
    finder.dismissNotice();

    // Further levels do not search again until an earlier level changes, even if the change is undone.
    const last = seed().rows.length - 1;
    recordFrom(page, SECRET, last);
    page.addLevel(view());
    fixture.detectChanges();
    expect(finder.status()).toBe('none');
    expect(host.querySelector('app-seed-notice-dialog')).toBeNull();
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    fixture.detectChanges();
    expect(finder.status()).toBe('stale');
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    fixture.detectChanges();
    expect(finder.status()).toBe('stale');
    recordFrom(page, SECRET, seed().rows.length - 1);
    page.addLevel(view());
    fixture.detectChanges();
    expect(['searching', 'ambiguous', 'none']).toContain(finder.status());
    expect(finder.progress()).toBeLessThan(1);
    await settle(finder);
    expect(state.seedMap().rng?.seed ?? null).toBeNull();
  });
});
