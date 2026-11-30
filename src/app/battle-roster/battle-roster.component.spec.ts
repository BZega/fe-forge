import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { baseStatsOf, FEMALE_ONLY_CLASS_NAMES, MAX_BASE_STATS, STAT_KEYS, toGrowth, UnitClass } from '../models/growth.models';
import { GrowthDataService } from '../services/growth-data.service';
import { SpoilerService } from '../services/spoiler.service';
import { DEFAULT_PROGRESSION_CONFIG } from '../models/class-progression';
import { ProjectionSaveStorageService } from '../services/projection-save-storage.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { DEFAULT_PROJECTION_OPTIONS } from '../projection-start-dialog/projection-start-dialog.component';
import { baselineDistributions } from '../models/character-baseline';
import { summarize } from '../models/stat-distribution';
import { BattleRosterComponent } from './battle-roster.component';

describe('BattleRosterComponent', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [BattleRosterComponent], providers: [provideRouter([])] });
  });

  it('offers random summoning and starts with empty saved-unit sections', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('app-searchable-select')).toBeNull();
    expect(host.querySelector('.summon-button')?.textContent?.trim()).toBe('Summon');
    expect(host.textContent).toContain('No units summoned.');
    expect(host.textContent).toContain('No saved Growth Mapper units.');
    expect(host.textContent).toContain('No saved projections with actual stats.');
  });

  it('restores summoned stats and history from browser storage and persists removals', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 1 ? 4.5 / 99 : 0);
    fixture.componentInstance.summonRandom();
    const original = fixture.componentInstance.summoned()[0];
    fixture.destroy();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    expect(restored.componentInstance.summoned()[0]).toEqual(original);
    restored.componentInstance.removeSummoned(original.id);
    restored.destroy();
    const empty = TestBed.createComponent(BattleRosterComponent);
    empty.detectChanges();
    expect(empty.componentInstance.summoned()).toEqual([]);
  });

  it('ignores malformed stored units without crashing the roster', () => {
    localStorage.setItem('fe-forge.battle-roster', JSON.stringify({ version: 1, units: [null, { level: 900 }] }));
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.summoned()).toEqual([]);
  });

  it('continues the same seeded progression after a browser reload', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    fixture.componentInstance.summonRandom(124);
    const checkpoint = localStorage.getItem('fe-forge.battle-roster')!;
    const first = fixture.componentInstance.summoned()[0];
    fixture.componentInstance.levelSummoned(first.id, 99);
    const expected = fixture.componentInstance.summoned()[0];
    localStorage.setItem('fe-forge.battle-roster', checkpoint);
    fixture.destroy();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    restored.componentInstance.levelSummoned(first.id, 99);
    expect(restored.componentInstance.summoned()[0]).toEqual(expected);
  });

  it('keeps legacy roster stats and historical progression unchanged', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    fixture.componentInstance.summonRandom(124);
    const stored = JSON.parse(localStorage.getItem('fe-forge.battle-roster')!);
    delete stored.units[0].progressionState;
    delete stored.units[0].history.startLevel;
    const legacy = structuredClone(stored.units[0]);
    localStorage.setItem('fe-forge.battle-roster', JSON.stringify(stored));
    fixture.destroy();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    const old = restored.componentInstance.summoned()[0];
    expect(old.stats).toEqual(legacy.stats);
    expect(old.history).toEqual(legacy.history);
    expect(old.progressionState).toBeNull();
    restored.componentInstance.levelSummoned(old.id, 99);
    expect(restored.componentInstance.summoned()[0].history!.levels.slice(0, legacy.history.levels.length))
      .toEqual(legacy.history.levels);
  });

  it('preserves imported projection and mapper builds without randomizing their classes', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const api = TestBed.inject(GrowthDataService);
    const unit = roster.summonableUnits().find((candidate) => candidate.canUseMounts)!;
    const classes = await firstValueFrom(api.getClasses());
    const base = classes[0];
    const mounted = classes.find((candidate) => candidate.name === 'Elephant Rider')!;
    const mount = (await firstValueFrom(api.getMounts())).find((candidate) => candidate.type === 'Elephant' && candidate.bondLevels.length > 0)!;
    const actualStats = toGrowth({ hp: 40, str: 20, mag: 10, spd: 20, dex: 20, def: 10, res: 10, lck: 10, cha: 10 });
    const projections = TestBed.inject(ProjectionSaveStorageService);
    const projection = projections.create('Imported projection', { source: 'manual', unit, name: unit.name, level: 1,
      className: base.name, stats: baseStatsOf(unit.name)!, chapters: [], routeKey: null, chapterNumber: null, baseStats: true,
      actuals: [{ level: 40, stats: actualStats, inGame: false }, { level: 10, stats: actualStats, inGame: false }], plan: [],
      steps: [{ fromLevel: 1, unitClass: base, mount: null, bondLevel: null }, { fromLevel: 35, unitClass: mounted, mount, bondLevel: 2 }],
      options: DEFAULT_PROJECTION_OPTIONS });
    const mapper = TestBed.inject(SeedSaveStorageService).create('Imported mapper', { unit: unit.name, statsLevel: 40,
      startStats: actualStats, availableClasses: [base.name, mounted.name], sections: [{ exam: null, unitClass: mounted.name,
        mount: mount.name, mountLevel: 2, abilities: [], weapon: null, rows: [toGrowth({ str: 1 })], reclasses: [], exams: [], comparators: [] }] });
    const before = JSON.stringify([projection.start, mapper.seed]);
    roster.summonSaved(roster.projectedActualUnits()[0]);
    roster.summonSaved(roster.savedMapperUnits()[0]);
    for (const imported of roster.summoned()) {
      expect(imported.stats).toEqual(actualStats);
      expect(imported.level).toBe(40);
      expect(imported.className).toBe(mounted.name);
      expect(imported.mountBondLevel).toBe(2);
      expect(imported.progressionState).toBeNull();
      roster.levelSummoned(imported.id, 50);
      const leveled = roster.summoned().find((entry) => entry.id === imported.id)!;
      expect(leveled.className).toBe(mounted.name);
      expect(leveled.mountBondLevel).toBe(2);
      expect(leveled.importedBuild).toEqual(imported.importedBuild);
      expect(leveled.progressionState?.allowClassChanges).toBeFalse();
      expect(leveled.progressionState?.classId).toBe(mounted.id);
    }
    expect(JSON.stringify([projection.start, mapper.seed])).toBe(before);
  });

  it('adds and removes a summoned unit', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;

    spyOn(Math, 'random').and.returnValue(0);
    roster.summonRandom();
    fixture.detectChanges();
    const unit = roster.summonableUnits()[0];
    expect(roster.summoned().map((entry) => entry.unitName)).toContain(unit.name);

    roster.removeSummoned(roster.summoned()[0].id);
    fixture.detectChanges();
    expect(roster.summoned()).toEqual([]);
  });

  it('shows the character profile and opens full details only on Ctrl+click', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    spyOn(Math, 'random').and.returnValue(0);
    roster.summonRandom();
    fixture.detectChanges();
    const unit = roster.summonableUnits()[0];

    const host = fixture.nativeElement as HTMLElement;
    const card = host.querySelector<HTMLElement>('.summoned-card')!;
    expect(card.textContent).toContain(unit.name);
    expect(card.textContent).toContain('Current class');
    expect(card.textContent).toContain('Max HP');
    expect(card.textContent).toContain('Lv 1');
    expect(card.textContent).toContain('Next: 0/100 EXP');
    expect(card.querySelector('.summoned-portrait')).not.toBeNull();

    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    card.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    fixture.detectChanges();
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain(unit.name);
    expect(dialog.textContent).toContain('Stats');
  });

  it('rolls a level through 99 without assigning Goliath an unusable class', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const api = TestBed.inject(GrowthDataService);
    const goliathIndex = roster.summonableUnits().findIndex((unit) => unit.name === 'Goliath');
    const unitRoll = (goliathIndex + 0.5) / roster.summonableUnits().length;
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 0 ? unitRoll : 0.999);

    roster.summonRandom();

    const summoned = roster.summoned()[0];
    expect(summoned.unitName).toBe('Goliath');
    expect(summoned.level).toBe(99);
    expect(api.mountTypeOfClass(summoned.className)).toBe('None');
    expect(summoned.mountName).toBeNull();
    const classes = await firstValueFrom(api.getClasses());
    const finalClass = classes.find((unitClass) => unitClass.name === summoned.className);
    expect(finalClass && api.canUseClass(roster.summonableUnits()[goliathIndex], finalClass)).toBeTrue();
  });

  it('does not roll female-only classes for a male character', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const maleIndex = roster.summonableUnits().findIndex((unit) => unit.gender === 'Male');
    const unitRoll = (maleIndex + 0.5) / roster.summonableUnits().length;
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 0 ? unitRoll : 0.999);

    roster.summonRandom();

    const summoned = roster.summoned()[0];
    expect(summoned.level).toBe(99);
    expect(FEMALE_ONLY_CLASS_NAMES.has(summoned.className)).toBeFalse();
  });

  it('caps generated stats without changing the base stats of later summons', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const unit = roster.summonableUnits()[0];
    const originalBase = { ...baseStatsOf(unit.name)! };
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 1 ? 0.999 : 0);
    roster.summonRandom();
    const lucky = roster.summoned()[0];
    expect(lucky.level).toBe(99);
    expect(lucky.tier).not.toBe('unranked');
    for (const stat of STAT_KEYS) expect(lucky.stats[stat]).toBeLessThanOrEqual(MAX_BASE_STATS[stat]);
    roster.summonRandom();
    const baseline = roster.summoned()[1];
    expect(baseline.level).toBe(1);
    expect(baseline.stats).toEqual(originalBase);
    expect(baseline.tier).toBe('common');
    expect(baseStatsOf(unit.name)).toEqual(originalBase);
  });

  it('opens read-only growth and projection views without changing the summon', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 1 ? 4.5 / 99 : 0);
    roster.summonRandom(undefined, { ...DEFAULT_PROGRESSION_CONFIG, tiers: DEFAULT_PROGRESSION_CONFIG.tiers.map((tier) =>
      tier.ranks.includes('Beginner') ? { ...tier, promotion: { ...tier.promotion, startLevel: 5, gateChance: 1 } } : tier) });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const snapshot = JSON.stringify(roster.summoned());
    host.querySelector('.summoned-card')!.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    fixture.detectChanges();
    expect(host.querySelector('.class-progression')?.textContent).toContain('Lv 5');
    host.querySelector<HTMLButtonElement>('.growth-mapper-button')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.growth-table tbody')?.querySelectorAll('tr').length).toBe(5);
    expect(host.querySelector('.growth-view input, .growth-view select')).toBeNull();
    host.querySelector<HTMLButtonElement>('.projected-stats-button')!.click();
    fixture.detectChanges();
    expect(host.querySelectorAll('.projection-table tbody tr').length).toBe(9);
    expect(host.querySelector('app-stat-histogram')).not.toBeNull();
    expect(host.querySelector('.projection-view input, .projection-view select')).toBeNull();
    expect(JSON.stringify(roster.summoned())).toBe(snapshot);
    expect(host.querySelector('.summoned-card')?.getAttribute('data-tier')).toBe(roster.summoned()[0].tier);
  });

  it('compares different random builds of the same character to one typical baseline', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const api = TestBed.inject(GrowthDataService);
    const rolls = [0, 74.5 / 99, 0.1, 0, 74.5 / 99, 0.9];
    let nextRoll = 0;
    spyOn(Math, 'random').and.callFake(() => rolls[nextRoll++] ?? 0);
    roster.summonRandom();
    roster.summonRandom();
    const [first, second] = roster.summoned();
    const unit = roster.summonableUnits()[0];
    const projected = baselineDistributions(api.withGrowthBonus(unit), 75, await firstValueFrom(api.getClasses()), {
      mounts: await firstValueFrom(api.getMounts()), mountTypeOfClass: (name) => api.mountTypeOfClass(name),
    });
    expect(first.level).toBe(75);
    expect(second.level).toBe(75);
    expect(first.history?.progression).not.toEqual(second.history?.progression);
    for (const stat of STAT_KEYS) {
      const firstRow = first.comparison.find((row) => row.stat === stat)!;
      const secondRow = second.comparison.find((row) => row.stat === stat)!;
      expect(firstRow.distribution).toEqual(projected[stat]);
      expect(firstRow.summary).toEqual(summarize(projected[stat]));
      expect(secondRow.distribution).toEqual(firstRow.distribution);
    }
    const variance = first.comparison.reduce((sum, row) => sum + row.summary.sd ** 2, 0);
    const baselineScore = first.comparison.reduce((sum, row) => sum + row.actual - row.summary.mean, 0) / Math.sqrt(variance);
    expect(first.score).toBeCloseTo(baselineScore, 12);
  });

  it('rolls a compatible mount with bond level 5 for mounted classes', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const roster = fixture.componentInstance;
    const api = TestBed.inject(GrowthDataService);
    const spoilers = TestBed.inject(SpoilerService);
    const classes: UnitClass[] = await firstValueFrom(api.getClasses());
    const units = roster.summonableUnits();
    const unitIndex = units.findIndex((unit) => {
      const beginnerClasses = spoilers.filter(classes.filter((candidate) =>
        candidate.rank === 'Beginner' && api.canUseClass(unit, candidate),
      ));
      return beginnerClasses.some((candidate) => api.mountTypeOfClass(candidate.name) !== 'None');
    });
    const unit = units[unitIndex];
    const beginnerClasses = spoilers.filter(classes.filter((candidate) =>
      candidate.rank === 'Beginner' && api.canUseClass(unit, candidate),
    ));
    const mountedClassIndex = beginnerClasses.findIndex((candidate) => api.mountTypeOfClass(candidate.name) !== 'None');
    const unitRoll = (unitIndex + 0.5) / units.length;
    const classRoll = (mountedClassIndex + 0.5) / beginnerClasses.length;
    const selectedClass = beginnerClasses[mountedClassIndex];
    spyOn(api, 'canUseClass').and.callFake((character, candidate) => candidate.rank === 'Base' || candidate.id === selectedClass.id);
    const randomValues = [unitRoll, 4.5 / 99, 0];
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomValues[randomCall++] ?? 0.999);

    roster.summonRandom(undefined, { ...DEFAULT_PROGRESSION_CONFIG, tiers: DEFAULT_PROGRESSION_CONFIG.tiers.map((tier) =>
      tier.ranks.includes('Beginner') ? { ...tier, promotion: { ...tier.promotion, startLevel: 5, gateChance: 1 } } : tier) });

    const summoned = roster.summoned()[0];
    expect(summoned.level).toBe(5);
    expect(summoned.className).toBe(beginnerClasses[mountedClassIndex].name);
    expect(summoned.mountName).not.toBeNull();
    expect(summoned.mountBondLevel).toBe(5);
    expect(summoned.history?.progression.map((step) => step.fromLevel)).toEqual([1, 5]);
    expect(summoned.history?.levels.map((row) => row.level)).toEqual([2, 3, 4, 5]);
    for (const stat of STAT_KEYS) {
      const gains = summoned.history!.levels.reduce((sum, row) => sum + row.gains[stat], 0);
      expect(summoned.history!.startStats[stat] + gains).toBe(summoned.stats[stat]);
    }
    expect(summoned.comparison.length).toBe(9);
    expect(Number.isFinite(summoned.score)).toBeTrue();
  });
});
