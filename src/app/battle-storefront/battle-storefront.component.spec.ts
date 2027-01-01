import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BattleRosterService } from '../services/battle-roster.service';
import { BattleStorefrontComponent } from './battle-storefront.component';
import { GrowthDataService } from '../services/growth-data.service';
import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';

describe('BattleStorefrontComponent', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [BattleStorefrontComponent],
      providers: [provideRouter([])],
    });
  });

  it('opens the scrollable modal picker, selects one character by characterOid, and updates inventory', () => {
    const roster = TestBed.inject(BattleRosterService);
    const first = roster.summonRandom(101)!;
    const second = roster.summonRandom(202)!;

    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.openPicker();
    fixture.detectChanges();
    expect(host.querySelector('.picker-modal')).not.toBeNull();
    expect(host.querySelectorAll('.picker-card').length).toBe(2);

    fixture.componentInstance.selectUnit(first);
    fixture.detectChanges();
    expect(host.querySelector('.picker-modal')).toBeNull();
    expect(fixture.componentInstance.selectedUnit()?.characterOid).toBe(first.characterOid);

    fixture.componentInstance.addItem(['Iron Sword']);
    fixture.componentInstance.toggleItem(0);
    fixture.detectChanges();
    expect(roster.getByOid(first.characterOid)?.equipment).toEqual(['Iron Sword']);
    expect(roster.getByOid(second.characterOid)?.equipment).toEqual([]);

    fixture.componentInstance.removeItem(0);
    fixture.detectChanges();
    expect(roster.getByOid(first.characterOid)?.equipment).toEqual([]);
  });

  it('toggles combat stats and growth rates while keeping basic stats visible', () => {
    const roster = TestBed.inject(BattleRosterService);
    const unit = roster.summonRandom(101)!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    fixture.componentInstance.selectUnit(unit);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const basic = host.querySelector('.basic-stats')!.textContent;
    const toggle = host.querySelector<HTMLButtonElement>('.growth-toggle')!;

    expect(host.querySelector('.combat-stats')).not.toBeNull();
    expect(host.querySelector('.growth-stats')).toBeNull();
    expect(Array.from(host.querySelectorAll('.basic-stats dt'), (element) => element.textContent?.trim()))
      .toEqual(['Str', 'Def', 'Mag', 'Res', 'Spd', 'Lck', 'Dex', 'Cha']);
    toggle.click();
    fixture.detectChanges();
    expect(host.querySelector('.combat-stats')).toBeNull();
    expect(host.querySelector('.growth-stats')?.textContent).toContain('%');
    expect(Array.from(host.querySelectorAll('.growth-stats dt'), (element) => element.textContent?.trim()))
      .toEqual(['HP', 'Str', 'Def', 'Mag', 'Res', 'Spd', 'Lck', 'Dex', 'Cha']);
    expect(host.querySelector('.basic-stats')?.textContent).toBe(basic);
    toggle.click();
    fixture.detectChanges();
    expect(host.querySelector('.combat-stats')).not.toBeNull();
    expect(host.querySelector('.basic-stats')?.textContent).toBe(basic);
  });

  it('updates combat stats and rating when equipment changes', () => {
    const roster = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    const unit = roster.summonRandom()!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    fixture.detectChanges();
    const combatRows = () => Array.from(fixture.nativeElement.querySelectorAll('.combat-stats > div') as NodeListOf<HTMLElement>,
      (row) => [row.querySelector('dt')?.textContent?.trim(), row.querySelector('dd')?.textContent?.trim()]);
    expect(combatRows()).toContain(['Atk', '--']);
    expect(combatRows()).toContain(['Hit', '--']);
    expect(combatRows()).toContain(['Crit', '--']);
    expect(combatRows()).toContain(['Rng', '--']);
    component.addItem(['Iron Sword']);
    component.toggleItem(0);
    fixture.detectChanges();
    const stats = component.totals()!;
    expect(component.combat()?.attack).toBe(stats.str + 9);
    expect(component.combat()?.hit).toBe(stats.dex + 90);
    expect(fixture.nativeElement.querySelector('.combat-stats').textContent).toContain('Phys');
    expect(fixture.nativeElement.querySelector('.identity-column').textContent).toContain('Rating');
    component.addItem(['Levin Sword']);
    component.toggleItem(1);
    fixture.detectChanges();
    expect(component.combat()?.attack).toBe(stats.mag + 12);
    expect(fixture.nativeElement.querySelector('.combat-stats').textContent).toContain('Mys');
    component.toggleItem(1);
    fixture.detectChanges();
    expect(combatRows()).toContain(['Atk', '--']);
    expect(combatRows()).toContain(['Hit', '--']);
  });

  it('shows base, class and capped modifiers while highlighting only modifiers', () => {
    const roster = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    const unit = roster.summonRandom()!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    const unitClass = component.unitClass()!;
    spyOn(component, 'unitClass').and.returnValue({ ...unitClass, bonusStats: { ...unitClass.bonusStats, def: 5 } });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const defense = () => Array.from(host.querySelectorAll('.basic-stats > div'))
      .find((row) => row.querySelector('dt')?.textContent?.trim() === 'Def')!;
    const classBonus = component.unitClass()?.bonusStats.def ?? 0;
    expect(defense().querySelector('app-stat-tooltip')!.textContent).toContain(`Base Value ${unit.stats.def} Class +${classBonus}`);
    expect(defense().querySelector('dd')?.classList.contains('stat-bonus')).toBeFalse();
    expect(host.querySelector('.fact-hp app-stat-tooltip')?.textContent).toContain(`Base Value ${unit.stats.hp}`);

    for (const [index, name] of ['Silver Shield', 'Strong-Plume Amulet+3', 'Bronze Sword+5'].entries()) {
      component.addItem([name]);
      component.toggleItem(index);
    }
    fixture.detectChanges();
    expect(defense().querySelector('app-stat-tooltip')!.textContent).toContain(`Base Value ${unit.stats.def} Class +${classBonus} Modifier +10`);
    expect(defense().querySelector('dd')?.classList.contains('stat-bonus')).toBeTrue();
    expect(component.totals()?.def).toBe(unit.stats.def + classBonus + 10);
  });

  it('highlights combat values boosted by basic stats and equipped abilities', () => {
    const roster = TestBed.inject(BattleRosterService);
    spyOn(Math, 'random').and.returnValue(0);
    const unit = roster.summonRandom()!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    component.addItem(['Iron Sword']);
    component.toggleItem(0);
    component.addItem(['Strong-Plume Charm']);
    component.toggleItem(1);
    roster.updateAbilities(unit.characterOid, ['Combat Basics']);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const row = (label: string) => Array.from(host.querySelectorAll('.combat-stats > div'))
      .find((entry) => entry.querySelector('dt')?.textContent?.trim() === label)!;
    expect(row('Phys').querySelector('app-stat-tooltip')!.textContent).toContain('Modifier +1');
    expect(row('Phys').querySelector('dd')?.classList.contains('stat-bonus')).toBeTrue();
    expect(row('Hit').querySelector('app-stat-tooltip')!.textContent).toContain('Modifier +4');
    expect(row('Avo').querySelector('app-stat-tooltip')!.textContent).toContain('Modifier +3');
    expect(row('Hit').querySelector('dd')?.classList.contains('stat-bonus')).toBeTrue();
  });

  it('shows boxed empty slots, Bld, and assigns a persisted battalion', () => {
    const roster = TestBed.inject(BattleRosterService);
    const unit = roster.summonRandom(101)!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const inventory = host.querySelector('.inventory-column')!;
    expect(inventory.querySelectorAll('.item-row').length + inventory.querySelectorAll(':scope > .sheet-row .empty-box').length)
      .toBeGreaterThanOrEqual(6);
    expect(host.querySelector('.identity-facts')?.textContent).toContain('Bld');
    expect(host.querySelector('.exp-bar')).not.toBeNull();

    const battalion = component.battalions().find((entry) => entry.str > 0)!;
    const before = component.totals()!.str;
    component.openAssign();
    expect(component.mountedClass() ? component.mountOpen() : component.battalionOpen()).toBeTrue();
    component.assignBattalion(battalion);
    fixture.detectChanges();
    if (component.mountedClass()) {
      expect(roster.getByOid(unit.characterOid)?.battalion).toBeNull();
      return;
    }
    expect(roster.getByOid(unit.characterOid)?.battalion).toBe(battalion.name);
    expect(host.querySelector('.companions .companion[aria-label^="Battalion"]')?.getAttribute('title')).toContain(battalion.name);
    expect(host.querySelector('.companions .companion[aria-label^="Battalion"] img')?.getAttribute('src'))
      .toBe(`icons/battalions/${battalion.type.toLowerCase()}.png`);
    if (!unit.mountName) expect(component.totals()!.str).toBe(before + battalion.str);
  });

  it('shows a class-specific mount icon even when no mount is equipped', async () => {
    const roster = TestBed.inject(BattleRosterService);
    const unit = roster.summonRandom(101)!;
    const classes = await firstValueFrom(TestBed.inject(GrowthDataService).getClasses());
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    const currentClass = signal(classes.find((entry) => entry.name === 'Dragoon')!);
    const currentUnit = signal({ ...unit, mountName: null as string | null, mountBondLevel: null as number | null });
    spyOn(component, 'unitClass').and.callFake(currentClass);
    spyOn(component, 'selectedUnit').and.callFake(currentUnit);
    const icon = () => fixture.nativeElement.querySelector('.companions .companion[aria-label^="Mount"] img') as HTMLImageElement | null;
    fixture.detectChanges();
    expect(icon()?.getAttribute('src')).toBe('icons/mounts/bau_inactive.png');
    currentUnit.update((entry) => ({ ...entry, mountName: 'Bau' }));
    fixture.detectChanges();
    expect(icon()?.getAttribute('src')).toBe('icons/mounts/bau_inactive.png');
    expect(icon()?.parentElement?.getAttribute('aria-label')).toBe('Mount: None');
    currentUnit.update((entry) => ({ ...entry, mountName: 'Wild Bau', mountBondLevel: 1 }));
    fixture.detectChanges();
    expect(icon()?.getAttribute('src')).toBe('icons/mounts/bau_active.png');
    currentClass.set(classes.find((entry) => entry.name === 'Gladiator')!);
    fixture.detectChanges();
    expect(icon()).toBeNull();
  });

  it('opens a categorized combat arts modal and keeps an empty icon box for abilities without art', () => {
    const roster = TestBed.inject(BattleRosterService);
    const unit = roster.summonRandom(101)!;
    roster.updateAbilities(unit.characterOid, ['Combat Basics']);
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    component.addItem(['Iron Sword']);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.item-row .icon-slot img')).not.toBeNull();
    const icon = host.querySelector<HTMLImageElement>('.ability-column .ability-row .icon-slot img')!;
    icon.dispatchEvent(new Event('error'));
    expect(icon.hidden).toBeTrue();
    expect(icon.closest('.icon-slot')).not.toBeNull();

    component.openSelection('arts');
    fixture.detectChanges();
    expect(component.rightView()).toBe('arts');
    expect(component.artTabs()[0]).toBe('ALL');
    expect(component.selectionGroups().every((group) => group.tab === group.label)).toBeTrue();
    expect(host.querySelector('app-picker-dialog')).not.toBeNull();
  });

  it('uses combat art category icons in the picker and equipped slots', () => {
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    spyOn(component, 'arts').and.returnValue([{ name: 'Tempest Spear', description: '', category: 'Spears' }]);
    component.selectionDialog.set('arts');
    expect(component.combatArtIcon('Tempest Spear')).toBe('icons/combat-arts/spear.png');
    expect(component.selectionGroups()[0].items[0].icon).toBe('icons/combat-arts/spear.png');
  });

  it('fills five combat-art slots before starting another column', () => {
    const unit = TestBed.inject(BattleRosterService).summonRandom(101)!;
    const fixture = TestBed.createComponent(BattleStorefrontComponent);
    const component = fixture.componentInstance;
    component.selectUnit(unit);
    component.rightView.set('arts');
    spyOn(component, 'artSlots').and.returnValue([0, 1, 2, 3, 4, 5]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      const slots = Array.from(host.querySelector<HTMLElement>('.combat-arts-list')!.children)
        .map((child) => child.getBoundingClientRect());
      expect(slots.length).toBe(6);
      for (let index = 1; index < 5; index++) {
        expect(slots[index].left).toBeCloseTo(slots[0].left, 0);
        expect(slots[index].top).toBeGreaterThan(slots[index - 1].top);
      }
      expect(slots[5].left).toBeGreaterThan(slots[0].left);
      expect(slots[5].top).toBeCloseTo(slots[0].top, 0);
    } finally {
      host.remove();
    }
  });
});
