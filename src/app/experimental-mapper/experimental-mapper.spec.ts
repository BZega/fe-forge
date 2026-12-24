import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';
import { advanceSeed, advanceSeedBy, EXPERIMENTAL_RULES, formatSeed, RNG_STAT_ORDER, rollPercent, simulateExam, simulateLevelUp } from '../models/deterministic-growth';
import { STAT_KEYS, Unit, UnitClass } from '../models/growth.models';
import { migrateSave } from '../models/seed-save';
import { SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { SeedSearchRunner } from '../seed-search/seed-search-runner';
import { MAX_LEVEL, SeedMapperStateService } from '../services/seed-mapper-state.service';
import { SeedSerializerService } from '../services/seed-serializer.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { SpoilerService } from '../services/spoiler.service';
import { AutoSeedFinder, AutoSeedFinderOptions, SEED_FINDER_OPTIONS } from './auto-seed-finder';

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
    state = TestBed.inject(SeedMapperStateService);
    state.reset();
    state.setUnit(unitId('Cai'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 10));
    // A new map already has its first level-up row.
    for (let index = 1; index < levels; index++) state.addLevel(state.seedMap().sections[0].id);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, host: fixture.nativeElement as HTMLElement };
  };
  const seed = () => state.seedMap().sections[0];
  /** Records exactly the stats the prediction raises (100%+ growths fill themselves). */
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
  /** Records the level-up a seed produces at a row without telling the mapper the seed. */
  const recordFrom = (page: SeedMapperPageComponent, secret: number, rowIndex: number) => {
    const view = page.sectionViews()[0];
    const growth = page.rowGrowth(view, rowIndex)!;
    const result = simulateLevelUp(advanceSeedBy(secret, page.slotOf(view, rowIndex)), growth, page.deterministic.roomAt(view, rowIndex),
      page.deterministic.minimumAt(page.levelOf(view, rowIndex)), EXPERIMENTAL_RULES);
    for (const stat of STAT_KEYS) {
      if (result.finalGains[stat] > 0 && growth[stat] < 100) state.toggleStat(seed().id, seed().rows[rowIndex].id, stat);
    }
  };
  /** Searches a small range on the main thread. */
  const smallSearch = (start: number, size: number): AutoSeedFinderOptions => ({
    space: { start, end: start + size }, runner: new SeedSearchRunner(null), scan: { sliceSize: 1 << 12 },
  });
  const settle = async (finder: AutoSeedFinder) => {
    for (let wait = 0; wait < 2000 && finder.status() === 'searching'; wait++) await new Promise((resolve) => setTimeout(resolve, 2));
  };

  it('offers deterministic stats in BETA and preserves the experimental URL', () => {
    const { page, host } = render();
    expect(page.experimental).toBeTrue();
    expect(page.betaView()).toBeTrue();
    expect(host.querySelector('.beta-toggle')).not.toBeNull();
    expect(host.querySelector('h1')!.textContent).toContain('Growth Planner');
    expect(host.querySelector('app-experimental-panel')).toBeNull();
    expect(host.querySelector('app-character-info')).not.toBeNull();
    expect(host.querySelector('app-seed-timeline')).not.toBeNull();
    expect(host.textContent).not.toContain('Find seed');
    expect(host.querySelector('[aria-label="Seed setup"] [aria-label="Part 3 begins at level"]')).not.toBeNull();
    TestBed.resetTestingModule();

    const standard = render(false);
    expect(standard.page.experimental).toBeFalse();
    expect(standard.page.seedFinder.status()).toBe('idle');
    expect(standard.page.betaView()).toBeFalse();
    expect(standard.host.querySelector('.beta-toggle')).not.toBeNull();
    expect(standard.host.querySelector('app-experimental-panel')).toBeNull();
    expect(standard.host.querySelector('.rng-badge')).toBeNull();
  });

  it('does not search while unchecked, and asks to check existing mapping when enabled', () => {
    const { fixture, page, host } = render(false, 1, smallSearch(SECRET, 1024));
    page.betaView.set(true);
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('idle');
    expect(host.querySelector('h1')!.textContent).toContain('Growth Mapper');
    page.setDeterministicEnabled(true);
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeTrue();
    expect(host.textContent).toContain('Check Seed');
    expect(host.querySelector('h1')!.textContent).toContain('Growth Planner');
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('idle');
    page.setDeterministicEnabled(false);
    expect(page.seedFinder.status()).toBe('idle');
  });

  it('persists a saved-branch check and its no-match fallback without overwriting map edits', async () => {
    const { fixture, page } = render(false, 5, smallSearch(SECRET + 1, 16));
    for (let row = 0; row < 5; row++) recordFrom(page, SECRET, row);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Mapped', serializer.toDto(state.snapshot()));
    page.betaView.set(true);
    page.setDeterministicEnabled(true);
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeTrue();
    page.checkSavedSeed();
    expect(page.needsSeedCheck()).toBeFalse();
    expect(storage.get(saved.id)!.seed.rng?.isChecked).toBeTrue();
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('none');
    expect(storage.get(saved.id)!.seed.sections[0].seedSearchIgnoredRows).toEqual([0, 1, 2, 3, 4]);
    const restored = migrateSave(JSON.parse(JSON.stringify(storage.get(saved.id)!)));
    page.requestLoad(restored);
    if (page.pending()) page.confirmPending();
    fixture.detectChanges();
    expect(page.needsSeedCheck()).toBeFalse();
    expect(seed().rows.every((row) => row.seedSearchIgnoredLevel)).toBeTrue();
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('idle');
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true })!;
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    const rates = page.rowGrowth(branch, 0)!;
    const result = simulateLevelUp(advanceSeedBy(SECRET, page.slotOf(branch, 0)), rates,
      page.deterministic.roomAt(branch, 0), page.deterministic.minimumAt(page.levelOf(branch, 0)), EXPERIMENTAL_RULES);
    for (const stat of STAT_KEYS) {
      if (result.finalGains[stat] > 0 && rates[stat] < 100) state.toggleStat(branchId, branch.section.rows[0].id, stat);
    }
    page.addLevel(page.sectionViews().find((view) => view.section.id === branchId)!);
    expect(page.seedFinder.status()).not.toBe('idle');
    expect(page.seedFinder.status()).not.toBe('invalid');
    await settle(page.seedFinder);
  });

  it('checks only the focused saved branch and uses a unique match', async () => {
    const { fixture, page } = render(false, 3, smallSearch(SECRET, 1));
    for (let row = 0; row < 3; row++) recordFrom(page, SECRET, row);
    state.addBranch(seed().id, seed().rows[0].id,
      { classId: page.sectionViews()[0].classId!, chance: 0, passed: true, reclass: true });
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Branches', serializer.toDto(state.snapshot()));
    page.betaView.set(true);
    page.setDeterministicEnabled(true);
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    page.timelineFocusId.set(seed().id);
    page.checkSavedSeed();
    await settle(page.seedFinder);
    fixture.detectChanges();
    expect(page.seedFinder.status()).toBe('found');
    expect(storage.get(saved.id)!.seed.rng?.seed).toBe(SECRET);
  });

  it('cancels a running search when deterministic stats are disabled', async () => {
    const { page } = render(true, 1, {
      space: { start: 0, end: 1 << 20 }, runner: new SeedSearchRunner(null), scan: { sliceSize: 1 },
    });
    recordFrom(page, SECRET, 0);
    page.addLevel(page.sectionViews()[0]);
    expect(page.seedFinder.status()).toBe('searching');
    page.setDeterministicEnabled(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(page.seedFinder.status()).toBe('idle');
    expect(page.deterministic.settings().seed).toBeNull();
  });

  it('retains ambiguous saved-map candidates for subsequent levels', async () => {
    const { page } = render(false, 1, smallSearch(SECRET - (1 << 15), 1 << 16));
    recordFrom(page, SECRET, 0);
    page.betaView.set(true);
    page.setDeterministicEnabled(true);
    page.checkSavedSeed();
    await settle(page.seedFinder);
    expect(page.seedFinder.status()).toBe('ambiguous');
    expect(page.seedFinder.candidateCount()).toBeGreaterThanOrEqual(2);
    expect(seed().rows[0].seedSearchIgnoredLevel).toBeUndefined();
    page.addLevel(page.sectionViews()[0]);
    recordFrom(page, SECRET, 1);
    page.addLevel(page.sectionViews()[0]);
    await settle(page.seedFinder);
    expect(['ambiguous', 'found']).toContain(page.seedFinder.status());
    expect(seed().rows[0].seedSearchIgnoredLevel).toBeUndefined();
  });

  /** The finder's caches, read for tests. */
  const cacheOf = (finder: AutoSeedFinder) => finder as unknown as { candidates: Uint32Array[]; remaining: { start: number; end: number }[] };
  const cachedCount = (finder: AutoSeedFinder) => cacheOf(finder).candidates.reduce((sum, seeds) => sum + seeds.length, 0);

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
    expect(page.deterministic.settings().seed).toBe(SECRET);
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
    expect(page.deterministic.settings().seed).toBe(SECRET);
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
    expect(page.needsSeedCheck()).toBeTrue();
  });

  it('does not save a check based on unsaved edits into the original map', () => {
    const { fixture, page, host } = render(false, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Original', serializer.toDto(state.snapshot()));
    page.betaView.set(true);
    page.setDeterministicEnabled(true);
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    state.toggleStat(seed().id, seed().rows[0].id, 'cha');
    page.checkSavedSeed();
    fixture.detectChanges();
    expect(storage.get(saved.id)!.seed.rng).toBeUndefined();
    expect(host.textContent).toContain('Save or overwrite this map');
  });

  it('does not persist an unsaved Part 3 setting while checking a loaded map', () => {
    const { page } = render(false, 1, smallSearch(SECRET, 1));
    recordFrom(page, SECRET, 0);
    const serializer = TestBed.inject(SeedSerializerService);
    const storage = TestBed.inject(SeedSaveStorageService);
    const saved = storage.create('Original', serializer.toDto(state.snapshot()));
    page.betaView.set(true);
    page.setDeterministicEnabled(true);
    page.requestLoad(saved);
    if (page.pending()) page.confirmPending();
    page.updateDeterministicSettings({ part3Level: 20 });
    page.checkSavedSeed();
    expect(storage.get(saved.id)!.seed.rng).toBeUndefined();
    expect(page.seedCheckMessage()).toContain('Save or overwrite');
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
    expect(badges().every((badge) => badge.classList.contains('rng-badge--projected'))).toBeTrue();
    expect(badges()[0].textContent!.trim()).toBe('◇');
    const ghosts = [0, 1, 2].reduce((sum, row) =>
      sum + STAT_KEYS.filter((stat) => page.deterministic.rowPrediction(view, row)!.result.finalGains[stat] > 0).length, 0);
    expect(host.querySelectorAll('.cell[data-predicted]').length).toBe(ghosts);
    expect(host.querySelectorAll('.cell--predicted').length).toBe((seed().rows.length - 3) * STAT_KEYS.length);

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
    expect(dialog.textContent).toContain('Predicted rolls are shown as whole percentages');
    expect(dialog.textContent).toContain('Estimated ranges');
    for (const cell of Array.from(dialog.querySelectorAll('.roll'))) {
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
    page.setSharedMark(parent(), 2, wrong, true);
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
    state.setInlineExam(seed().id, seed().rows[1].id, { classId: classId('Gladiator'), chance: 100, passed: true });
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
      expect(displayed).toEqual(STAT_KEYS.map((stat) => `${growth[stat]}%`));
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
    page.setDeterministicEnabled(false);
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
    expect(suggestions()).toContain('Dancer');
    state.setStatsLevel(98);
    expect(names()).toContain('Dancer');

    state.setUnit(unitId('Cai'));
    state.setClass(seed().id, classId('Noble/Commoner'));
    state.setStatsLevel(1);
    page.setDeterministicEnabled(false);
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
    for (const name of ['Gladiator', 'Hunter', 'Soldier', 'Ornius Rider']) expect(defNames(0)).toContain(name);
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

    const button = host.querySelector<HTMLButtonElement>('.tgrid-add[aria-label^="Branch at Lv 5"]')!;
    expect(button.textContent!.trim()).toBe('!');
    button.click();
    fixture.detectChanges();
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
    const examButton = host.querySelector<HTMLButtonElement>('.tgrid-note .rng-exam')!;
    expect(examButton.textContent).toContain(inline.result.passed ? 'Predicted pass' : 'Predicted fail');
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
      expect(host.querySelector('app-exam-dialog .hint--predicted')!.textContent).toContain(`predicts a ${expected ? 'pass' : 'fail'}`);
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
    expect(host.querySelector('app-exam-dialog .known')).toBeNull();
    const examSlot = page.slotOf(page.sectionViews()[0], 29) + 1;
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

  it('uses fixed minimums and accepts the Part 3 level in Selection', () => {
    const { fixture, page, host } = render();
    expect(page.deterministic.minimumAt(10)).toBe(2);
    const input = host.querySelector<HTMLInputElement>('[aria-label="Seed setup"] input[aria-label="Part 3 begins at level"]')!;
    input.value = '20';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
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
    expect(page.deterministic.settings().part3Level).toBeNull();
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
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: dto })));
    state.reset();
    expect(state.seedMap().rng).toBeUndefined();
    state.restore(serializer.fromDto(loaded.seed), null);
    expect(state.seedMap().rng).toEqual({ seed: SECRET, slot: 2, part3Level: 30, source: 'search' });
    expect(seed().rows.flatMap((row, index) => (row.predicted ? [index] : []))).toEqual(predicted);
    const { rng: _, ...older } = dto;
    const olderSections = older.sections.map(({ predictedRows: __, ...section }) => section);
    const migrated = migrateSave({ version: 2, seed: { ...older, sections: olderSections } }).seed;
    expect(migrated.rng).toBeUndefined();
    expect(migrated.sections[0].predictedRows).toBeUndefined();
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
    expect(state.seedMap().rng).toEqual(jasmine.objectContaining({ seed: SECRET, slot: 0, source: 'search' }));
    fixture.detectChanges();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(MAX_LEVEL);
    expect(host.querySelectorAll('.rng-badge--conflict').length).toBe(0);
    const notice = host.querySelector<HTMLElement>('app-seed-notice-dialog')!;
    expect(notice.textContent).toContain('Seed found');
    expect(notice.textContent).toContain(formatSeed(SECRET));
    notice.querySelector<HTMLButtonElement>('.button--primary')!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-seed-notice-dialog')).toBeNull();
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
