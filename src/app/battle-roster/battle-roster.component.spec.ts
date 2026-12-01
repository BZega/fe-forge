import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { baseStatsOf, FEMALE_ONLY_CLASS_NAMES, MAX_BASE_STATS, STAT_KEYS, UnitClass } from '../models/growth.models';
import { GrowthDataService } from '../services/growth-data.service';
import { SpoilerService } from '../services/spoiler.service';
import { DEFAULT_PROGRESSION_CONFIG } from '../models/class-progression';
import { baselineDistributions } from '../models/character-baseline';
import { summarize } from '../models/stat-distribution';
import { BattleGoldService } from '../services/battle-gold.service';
import {
  BattleRosterService,
  MAX_SAVED_UNITS,
  MAX_SESSION_UNITS,
  MAX_TOTAL_UNITS,
  ROSTER_STORAGE_KEY,
} from '../services/battle-roster.service';
import { BattleRosterComponent } from './battle-roster.component';

describe('BattleRosterComponent', () => {
  const configure = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [BattleRosterComponent], providers: [provideRouter([])] });
  };

  beforeEach(() => {
    localStorage.clear();
    configure();
  });

  it('offers random summoning without Growth Mapper or Projected Stats summon sections', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('app-searchable-select')).toBeNull();
    expect(host.querySelector('.summon-button')?.textContent?.trim()).toBe('Summon');
    expect(host.textContent).toContain('0/75 saved');
    expect(host.textContent).toContain('No units summoned yet.');
    expect(host.textContent).not.toContain('Growth Mapper saves');
    expect(host.textContent).not.toContain('Projected stats with actuals');
  });

  it('restores summoned stats, characterOid, and history from browser storage and persists removals', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    let randomCall = 0;
    spyOn(Math, 'random').and.callFake(() => randomCall++ === 1 ? 4.5 / 99 : 0);
    fixture.componentInstance.summonRandom();
    const original = fixture.componentInstance.summoned()[0];
    expect(original.characterOid).toBeTruthy();
    fixture.destroy();

    configure();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    expect(restored.componentInstance.summoned()[0]).toEqual(original);
    restored.componentInstance.removeSummoned(original.id);
    restored.destroy();

    configure();
    const empty = TestBed.createComponent(BattleRosterComponent);
    empty.detectChanges();
    expect(empty.componentInstance.summoned()).toEqual([]);
  });

  it('ignores malformed stored units without crashing the roster', () => {
    localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify({ version: 1, units: [null, { level: 900 }] }));
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.summoned()).toEqual([]);
  });

  it('continues the same seeded progression after a browser reload', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    fixture.componentInstance.summonRandom(124);
    const checkpoint = localStorage.getItem(ROSTER_STORAGE_KEY)!;
    const first = fixture.componentInstance.summoned()[0];
    fixture.componentInstance.levelSummoned(first.id, 99);
    const expected = fixture.componentInstance.summoned()[0];
    localStorage.setItem(ROSTER_STORAGE_KEY, checkpoint);
    fixture.destroy();

    configure();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    restored.componentInstance.levelSummoned(first.id, 99);
    expect(restored.componentInstance.summoned()[0]).toEqual(expected);
  });

  it('keeps legacy roster stats and historical progression unchanged and backfills characterOid', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    fixture.componentInstance.summonRandom(124);
    const stored = JSON.parse(localStorage.getItem(ROSTER_STORAGE_KEY)!);
    delete stored.units[0].progressionState;
    delete stored.units[0].history.startLevel;
    delete stored.units[0].characterOid;
    const legacy = structuredClone(stored.units[0]);
    localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(stored));
    fixture.destroy();

    configure();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    const old = restored.componentInstance.summoned()[0];
    expect(old.characterOid).toBeTruthy();
    expect(old.stats).toEqual(legacy.stats);
    expect(old.history).toEqual(legacy.history);
    expect(old.progressionState).toBeNull();
    restored.componentInstance.levelSummoned(old.id, 99);
    expect(restored.componentInstance.summoned()[0].history!.levels.slice(0, legacy.history.levels.length))
      .toEqual(legacy.history.levels);
  });

  it('saves up to 75 summoned characters in localStorage, keeps 25 session-only, and caps at 100', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    TestBed.inject(BattleGoldService).credit(10000);
    spyOn(Math, 'random').and.returnValue(0);

    for (let i = 0; i < MAX_TOTAL_UNITS + 5; i++) {
      service.summonRandom(i + 1);
    }

    expect(service.summoned().length).toBe(MAX_TOTAL_UNITS);
    expect(service.savedCount()).toBe(MAX_SAVED_UNITS);
    expect(service.sessionCount()).toBe(MAX_SESSION_UNITS);
    expect(service.atCapacity()).toBeTrue();
    expect(service.summoned().filter((u) => !u.sessionOnly).length).toBe(MAX_SAVED_UNITS);
    expect(service.summoned().filter((u) => u.sessionOnly).length).toBe(MAX_SESSION_UNITS);

    const persisted = JSON.parse(localStorage.getItem(ROSTER_STORAGE_KEY)!);
    expect(persisted.units.length).toBe(MAX_SAVED_UNITS);
    expect(persisted.units[0].progressionState?.distributions).toBeUndefined();
    fixture.destroy();

    configure();
    const reloaded = TestBed.createComponent(BattleRosterComponent);
    reloaded.detectChanges();
    expect(reloaded.componentInstance.summoned().length).toBe(MAX_SAVED_UNITS);
    expect(reloaded.componentInstance.sessionCount()).toBe(0);
  });

  it('modifies equipment, abilities, and arena experience by characterOid', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    const created = service.summonRandom()!;
    expect(created.level).toBe(1);

    service.addInventoryItem(created.characterOid, 'Iron Sword');
    service.updateEquipment(created.characterOid, ['Iron Sword']);
    expect(service.updateAbilities(created.characterOid, ['Combat Arts +1'])).toBeNull();
    service.updateAbilities(created.characterOid, ['Combat Basics']);
    service.awardExperience(created.characterOid, 145);

    const updated = service.getByOid(created.characterOid)!;
    expect(updated.equipment).toEqual(['Iron Sword']);
    expect(updated.abilities).toEqual(['Combat Basics']);
    expect(updated.level).toBe(2);
    expect(updated.experience).toBe(45);
    fixture.destroy();

    configure();
    const reloaded = TestBed.createComponent(BattleRosterComponent);
    reloaded.detectChanges();
    const restored = TestBed.inject(BattleRosterService).getByOid(created.characterOid)!;
    expect(restored.equipment).toEqual(['Iron Sword']);
    expect(restored.abilities).toEqual(['Combat Basics']);
    expect(restored.level).toBe(2);
    expect(restored.experience).toBe(45);
  });

  it('disables summons at zero gold and refunds exactly once when a unit is removed', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    for (let count = 0; count < 10; count++) service.summonRandom();
    fixture.detectChanges();
    expect(service.summoned().length).toBe(10);
    expect(fixture.nativeElement.querySelector('.summon-button').disabled).toBeTrue();
    expect(service.summonRandom()).toBeNull();
    const removed = service.summoned()[0];
    service.removeByOid(removed.characterOid);
    service.removeByOid(removed.characterOid);
    expect(TestBed.inject(BattleGoldService).available()).toBe(100);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.summon-button').disabled).toBeFalse();
  });

  it('keeps six items, enforces one item per slot, and never equips an unusable weapon', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    const api = TestBed.inject(GrowthDataService);
    spyOn(Math, 'random').and.returnValue(0);
    const unit = service.summonRandom()!;
    const { ITEMS } = await import('../models/equipment');
    const shields = ITEMS.filter((item) => item.WeaponType === 'Shield');
    const spear = ITEMS.find((item) => item.WeaponType === 'Spear')!;
    const base = (await firstValueFrom(api.getClasses())).find((entry) => entry.rank === 'Base')!;
    expect(base.skills.spear).toBeTrue();
    for (let count = 0; count < 4; count++) service.addInventoryItem(unit.characterOid, shields[0].Name);
    service.addInventoryItem(unit.characterOid, shields[1].Name);
    service.addInventoryItem(unit.characterOid, spear.Name);
    expect(service.addInventoryItem(unit.characterOid, spear.Name)).toBeNull();
    service.toggleEquippedItem(unit.characterOid, 0);
    service.toggleEquippedItem(unit.characterOid, 4);
    service.toggleEquippedItem(unit.characterOid, 5);
    const equipped = service.getByOid(unit.characterOid)!;
    expect(equipped.inventory.length).toBe(6);
    expect(equipped.equipment).toEqual([shields[1].Name, spear.Name]);
    service.removeInventoryItem(unit.characterOid, 4);
    expect(service.getByOid(unit.characterOid)!.equipment).toEqual([spear.Name]);
  });

  it('purchases a capped permanent booster and preserves it and the gold charge after reload', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    const unit = service.summonRandom()!;
    const gold = TestBed.inject(BattleGoldService);
    gold.credit(9100);
    expect(service.buyBooster(unit.characterOid, 'str')?.stats.str).toBe(unit.stats.str + 2);
    expect(gold.available()).toBe(0);
    expect(service.buyBooster(unit.characterOid, 'str')).toBeNull();
    fixture.destroy();
    configure();
    const restored = TestBed.createComponent(BattleRosterComponent);
    restored.detectChanges();
    const loaded = TestBed.inject(BattleRosterService).getByOid(unit.characterOid)!;
    expect(loaded.stats.str).toBe(unit.stats.str + 2);
    expect(loaded.boosters.str).toBe(1);
    expect(TestBed.inject(BattleGoldService).available()).toBe(0);
    TestBed.inject(BattleRosterService).awardExperience(unit.characterOid, 100);
    expect(TestBed.inject(BattleRosterService).getByOid(unit.characterOid)!.stats.str).toBeGreaterThanOrEqual(unit.stats.str + 2);
  });

  it('reverses gold transactions and roster changes when saving the roster fails', () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const service = TestBed.inject(BattleRosterService);
    const gold = TestBed.inject(BattleGoldService);
    const unit = service.summonRandom(101)!;
    gold.credit(9100);
    const balance = gold.available();
    const saved = localStorage.getItem(ROSTER_STORAGE_KEY);
    const setItem = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(function (key: string, value: string) {
      if (key === ROSTER_STORAGE_KEY) throw new DOMException('Storage full', 'QuotaExceededError');
      setItem.call(localStorage, key, value);
    });

    expect(service.summonRandom(202)).toBeNull();
    expect(service.buyBooster(unit.characterOid, 'str')).toBeNull();
    service.removeByOid(unit.characterOid);
    expect(service.summoned()).toEqual([unit]);
    expect(gold.available()).toBe(balance);
    expect(localStorage.getItem(ROSTER_STORAGE_KEY)).toBe(saved);
    expect(service.storageError()).toBeTruthy();
  });

  it('never lets a mount and a battalion coexist, and drops mounts from unmounted classes', async () => {
    const fixture = TestBed.createComponent(BattleRosterComponent);
    fixture.detectChanges();
    const api = TestBed.inject(GrowthDataService);
    const unit = TestBed.inject(BattleRosterService).summonRandom(101)!;
    const classes = await firstValueFrom(api.getClasses());
    const mounted = classes.find((entry) => api.mountTypeOfClass(entry.name) !== 'None')!;
    const mount = (await firstValueFrom(api.getMounts())).find((entry) => entry.type === api.mountTypeOfClass(mounted.name))!;
    const unmounted = classes.find((entry) => entry.rank !== 'Base' && api.mountTypeOfClass(entry.name) === 'None')!;
    const reload = (className: string) => {
      const stored = JSON.parse(localStorage.getItem(ROSTER_STORAGE_KEY)!);
      Object.assign(stored.units[0], { className, mountName: mount.name, mountBondLevel: 1, battalion: null });
      localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(stored));
      configure();
      TestBed.createComponent(BattleRosterComponent).detectChanges();
      return TestBed.inject(BattleRosterService);
    };

    const dropped = reload(unmounted.name);
    expect(dropped.getByOid(unit.characterOid)!.mountName).toBeNull();
    expect(dropped.updateMount(unit.characterOid, mount.name)).toBeNull();
    const battalion = (await firstValueFrom(api.getBattalions()))[0];
    expect(dropped.updateBattalion(unit.characterOid, battalion.name)?.battalion).toBe(battalion.name);

    const service = reload(mounted.name);
    expect(service.getByOid(unit.characterOid)!.mountName).toBe(mount.name);
    expect(service.updateBattalion(unit.characterOid, battalion.name)).toBeNull();
    expect(service.getByOid(unit.characterOid)!.mountName).toBe(mount.name);
    expect(service.updateMount(unit.characterOid, null)!.mountName).toBeNull();
    const remounted = service.updateMount(unit.characterOid, mount.name)!;
    expect(remounted.mountName).toBe(mount.name);
    expect(remounted.battalion).toBeNull();
    expect(remounted.progressionState?.mountId).toBe(mount.id);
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
