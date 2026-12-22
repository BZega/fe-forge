import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { abilityIconUrl, battalionIconUrl, combatArtIconUrl, equipmentIconUrl, mountIconUrl, skillIconUrl } from '../icon-links';
import { battleAbilityDescriptions, battleCombatStats, canEquipItem, classAbilitiesFor, classFromName, classHistory, combatArtLimit, itemSkill, learnedMagic, learnedOptions, statTotals } from '../models/battle-loadout';
import { EquipmentDialogComponent } from '../equipment-dialog/equipment-dialog.component';
import { BattalionDialogComponent } from '../battalion-dialog/battalion-dialog.component';
import { StatIncreaseMenuComponent } from '../stat-increase-menu/stat-increase-menu.component';
import { inGameBonus, inGameBonusParts, personalBonusesAt } from '../models/bonuses';
import { equipmentSlot, ITEMS, Item, MAX_INVENTORY_ITEMS } from '../models/equipment';
import { Battalion, characterKey, CLASS_LEVEL_CONFIGS, GrowthRates, isEquippedMount, Mount, mountGrowthAt, STAT_KEYS, STAT_LABELS, StatBoostAbility, StatKey, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { buildFromStrength, classLevelGate, levelUpGrowth } from '../models/recruitment.models';
import { CompactBreakdown, SHEET_ATTACK_DESCRIPTIONS, SHEET_BASIC_DESCRIPTIONS, SHEET_COMBAT_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS, SHEET_IDENTITY_DESCRIPTIONS, buildBreakdown, compactBreakdown, hasStatBonus, statBreakdown } from '../models/stat-display';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import { BoosterKey, STAT_BOOSTERS } from '../models/stat-boosters';
import { PickerDialogComponent, PickerGroup } from '../picker-dialog/picker-dialog.component';
import { BattleRosterService, RosterUnit } from '../services/battle-roster.service';
import { GrowthDataService } from '../services/growth-data.service';
import { RecruitmentDataService } from '../services/recruitment-data.service';

@Component({
  selector: 'app-battle-storefront',
  imports: [BattalionDialogComponent, EquipmentDialogComponent, PickerDialogComponent, RouterLink, StatIncreaseMenuComponent, StatTooltipComponent],
  templateUrl: './battle-storefront.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/stat-popover.scss', './battle-storefront.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleStorefrontComponent {
  private readonly roster = inject(BattleRosterService);
  private readonly api = inject(GrowthDataService);
  private readonly recruitment = inject(RecruitmentDataService);
  private readonly units = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });
  private readonly mounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });
  private readonly statAbilities = toSignal(this.api.getStatBoostAbilities(), { initialValue: [] as StatBoostAbility[] });
  readonly battalions = toSignal(this.api.getBattalions(), { initialValue: [] as Battalion[] });
  readonly battalionOpen = signal(false);
  readonly mountOpen = signal(false);
  readonly summoned = this.roster.summoned;
  readonly canBuyBooster = this.roster.canBuyBooster;
  readonly selectedOid = signal<string | null>(null);
  readonly pickerOpen = signal(false);
  readonly pickerQuery = signal('');
  readonly inventoryOpen = signal(false);
  readonly selectionDialog = signal<'arts' | 'abilities' | null>(null);
  readonly boostersOpen = signal(false);
  readonly middleView = signal<'items' | 'magic'>('items');
  readonly rightView = signal<'abilities' | 'arts'>('abilities');
  readonly showGrowth = signal(false);
  readonly sheetStatKeys: StatKey[] = ['str', 'def', 'mag', 'res', 'spd', 'lck', 'dex', 'cha'];
  readonly sheetGrowthStatKeys: StatKey[] = ['hp', ...this.sheetStatKeys];
  readonly statLabels = STAT_LABELS;
  readonly basicDescriptions = SHEET_BASIC_DESCRIPTIONS;
  readonly growthDescriptions = SHEET_GROWTH_DESCRIPTIONS;
  readonly identityDescriptions = SHEET_IDENTITY_DESCRIPTIONS;
  readonly compactBreakdown = compactBreakdown;
  readonly boosters = STAT_BOOSTERS;
  readonly inventorySlots = Array.from({ length: MAX_INVENTORY_ITEMS }, (_, index) => index);
  readonly classSlots = [0, 1, 2];
  readonly abilitySlots = [0, 1, 2, 3, 4];
  readonly abilityIconUrl = abilityIconUrl;
  readonly battalionIconUrl = battalionIconUrl;
  readonly selectedUnit = computed<RosterUnit | null>(() => this.roster.getByOid(this.selectedOid()));
  readonly unitClass = computed(() => {
    const unit = this.selectedUnit();
    return unit ? classFromName(unit.className, this.classes()) : null;
  });
  readonly visitedClasses = computed(() => {
    const unit = this.selectedUnit();
    return unit ? classHistory(this.classes(), unit.history?.progression ?? [], unit.className) : [];
  });
  readonly classAbilities = computed(() => classAbilitiesFor(this.unitClass()));
  readonly personalAbility = computed(() => {
    const unit = this.selectedUnit();
    return unit ? this.recruitment.forUnit(unit.unitName)?.personalAbility ?? null : null;
  });
  readonly bloodmarks = computed(() => {
    const unit = this.selectedUnit();
    return unit ? this.recruitment.forUnit(unit.unitName)?.bloodmarks ?? [] : [];
  });
  readonly artLimit = computed(() => combatArtLimit(this.unitClass()));
  readonly artSlots = computed(() => Array.from({ length: this.artLimit() }, (_, index) => index));
  readonly arts = computed(() => {
    const unit = this.selectedUnit();
    return unit ? learnedOptions(unit.unitName, unit.level, this.visitedClasses(), 'arts') : [];
  });
  readonly abilities = computed(() => {
    const unit = this.selectedUnit();
    return unit ? learnedOptions(unit.unitName, unit.level, this.visitedClasses(), 'abilities') : [];
  });
  readonly magic = computed(() => {
    const unit = this.selectedUnit();
    return unit ? learnedMagic(unit.unitName, unit.level, this.unitClass()) : [];
  });
  readonly attackMagic = computed(() => this.magic().filter((spell) => spell.attack));
  readonly assistMagic = computed(() => this.magic().filter((spell) => !spell.attack));
  readonly inventoryItems = ITEMS.filter((item) => !['Black Magic', 'White Magic'].includes(item.WeaponType));
  readonly selectionGroups = computed<PickerGroup[]>(() => {
    const toItem = (entry: { name: string; description: string; category?: string }) => ({
      id: entry.name, name: entry.name, description: entry.description,
      icon: this.selectionDialog() === 'arts' ? combatArtIconUrl(entry.category) : null,
    });
    if (this.selectionDialog() !== 'arts') return [{ label: '', items: this.abilities().map(toItem) }];
    return this.artTabs().slice(1).map((category) => ({ label: category, tab: category,
      items: this.arts().filter((art) => (art.category ?? 'Class') === category).map(toItem) }));
  });
  readonly artTabs = computed(() => ['ALL', ...new Set(this.arts().map((art) => art.category ?? 'Class'))]);
  combatArtIcon(name: string): string | null {
    return combatArtIconUrl(this.arts().find((art) => art.name === name)?.category);
  }
  readonly filteredUnits = computed(() => {
    const query = this.pickerQuery().trim().toLowerCase();
    return this.summoned().filter((unit) => `${unit.unitName} ${unit.displayClassName} ${unit.tier}`.toLowerCase().includes(query));
  });
  readonly growth = computed<GrowthRates | null>(() => {
    const unit = this.selectedUnit();
    const unitClass = this.unitClass();
    const character = unit ? this.units().find((entry) => entry.name === unit.unitName) ?? null : null;
    const mount = this.mounts().find((entry) => entry.name === unit?.mountName) ?? null;
    return character && unitClass && unit ? levelUpGrowth(this.api.withGrowthBonus(character), unitClass, unit.level, mount, unit.mountBondLevel) : null;
  });
  readonly growthDetails = computed(() => {
    const unit = this.selectedUnit();
    const unitClass = this.unitClass();
    const character = unit ? this.units().find((entry) => entry.name === unit.unitName) : null;
    if (!unit || !unitClass || !character) return null;
    const adjusted = this.api.withGrowthBonus(character);
    const base = this.units().find((entry) => entry.name === characterKey(character.name)) ?? character;
    const config = CLASS_LEVEL_CONFIGS[unitClass.name];
    const levelBonus = toGrowth(config ? config.bonuses[classLevelGate(config, unit.level)] : null);
    const mount = this.mounts().find((entry) => entry.name === unit.mountName) ?? null;
    const assigned = mountGrowthAt(mount, unit.mountBondLevel);
    return Object.fromEntries(STAT_KEYS.map((stat) => [stat, compactBreakdown(base[stat], unitClass[stat] + levelBonus[stat],
      assigned[stat] * (config?.mountMultiplier ?? 1), adjusted[stat] - base[stat], '%')])) as Record<StatKey, CompactBreakdown>;
  });
  readonly battalion = computed(() => {
    const name = this.selectedUnit()?.battalion;
    return name ? this.battalions().find((entry) => entry.name === name) ?? null : null;
  });
  readonly mountedClass = computed(() => {
    const unitClass = this.unitClass();
    return !!unitClass && this.api.mountTypeOfClass(unitClass.name) !== 'None';
  });
  readonly mountEquipped = computed(() =>
    isEquippedMount(this.mounts().find((entry) => entry.name === this.selectedUnit()?.mountName)));
  readonly mountIcon = computed(() => {
    const unitClass = this.unitClass();
    return unitClass ? mountIconUrl(this.api.mountTypeOfClass(unitClass.name), this.mountEquipped()) : null;
  });
  readonly mountOptions = computed(() => {
    const unit = this.selectedUnit();
    return unit ? this.roster.mountsFor(unit.characterOid) : [];
  });
  readonly mountGroups = computed<PickerGroup[]>(() => [{ label: '', items: this.mountOptions()
    .map((mount) => ({ id: mount.name, name: mount.name, description: mount.type })) }]);
  readonly totals = computed<GrowthRates | null>(() => {
    const unit = this.selectedUnit();
    if (!unit) return null;
    const active = new Set([...unit.abilities, ...this.classAbilities().map((entry) => entry.name)]);
    const abilities = this.statAbilities().filter((entry) => active.has(entry.name));
    const mount = this.mounts().find((entry) => entry.name === unit.mountName) ?? null;
    return statTotals(unit.stats, inGameBonus(unit.unitName, unit.level, this.unitClass(), mount, unit.mountBondLevel,
      { equipment: [...unit.equipment, ...(unit.equippedMagic ? [unit.equippedMagic] : [])], abilities, weapon: null,
        battalion: this.battalion(), excludeAttackOnlyPersonal: true }));
  });
  readonly statDetails = computed(() => {
    const unit = this.selectedUnit();
    const totals = this.totals();
    if (!unit || !totals) return null;
    const classStats = this.unitClass()?.bonusStats;
    const active = new Set([...unit.abilities, ...this.classAbilities().map((entry) => entry.name)]);
    const abilities = this.statAbilities().filter((entry) => active.has(entry.name));
    const mount = this.mounts().find((entry) => entry.name === unit.mountName) ?? null;
    const parts = inGameBonusParts(unit.unitName, unit.level, this.unitClass(), mount, unit.mountBondLevel,
      { equipment: [...unit.equipment, ...(unit.equippedMagic ? [unit.equippedMagic] : [])], abilities, weapon: null,
        battalion: this.battalion(), excludeAttackOnlyPersonal: true });
    return Object.fromEntries(STAT_KEYS.map((stat) => {
      const base = Math.min(99, unit.stats[stat]);
      const classBonus = classStats?.[stat] ?? 0;
      return [stat, { title: statBreakdown(base, classBonus, parts.assigned[stat], parts.modifier[stat],
        base + classBonus + parts.assigned[stat] + parts.modifier[stat] < 0),
        classBonus, assigned: parts.assigned[stat], modifier: parts.modifier[stat],
        breakdown: compactBreakdown(base, classBonus, parts.assigned[stat], parts.modifier[stat], '',
          base + classBonus + parts.assigned[stat] + parts.modifier[stat] < 0),
        boosted: hasStatBonus(parts.assigned[stat] + parts.modifier[stat]) }];
    })) as Record<StatKey, { title: string; breakdown: CompactBreakdown; boosted: boolean; classBonus: number; assigned: number; modifier: number }>;
  });
  readonly combat = computed(() => {
    const unit = this.selectedUnit();
    const stats = this.totals();
    if (!unit || !stats) return null;
    const personal = this.personalAbility();
    const abilities = battleAbilityDescriptions([...new Set([...unit.abilities, ...this.classAbilities().map((entry) => entry.name)])]);
    const personalBonuses = personalBonusesAt(unit.unitName, unit.level);
    const personalBuild = personalBonuses.reduce((sum, bonus) => sum + (bonus.boosts.bld ?? 0), 0);
    return battleCombatStats(stats, [...unit.equipment, ...(unit.equippedMagic ? [unit.equippedMagic] : [])],
      [...abilities, ...(personal ? [{ description: personal.description, excludeBuild: true }] : [])], this.unitClass(),
      buildFromStrength(stats.str) + personalBuild);
  });
  readonly combatDetails = computed(() => {
    const unit = this.selectedUnit();
    const actual = this.combat();
    if (!unit || !actual) return null;
    const baseStats = statTotals(unit.stats, toGrowth(this.unitClass()?.bonusStats));
    const baseline = battleCombatStats(baseStats, [...unit.equipment, ...(unit.equippedMagic ? [unit.equippedMagic] : [])],
      [], this.unitClass(), buildFromStrength(baseStats.str), false);
    const keys = ['attack', 'prt', 'rsl', 'attackSpeed', 'hit', 'avo', 'crit', 'ddg', 'build', 'rating'] as const;
    return Object.fromEntries(keys.map((key) => {
      const current = actual[key];
      const base = baseline[key];
      const modifier = current !== null && base !== null ? current - base : 0;
      return [key, { boosted: hasStatBonus(modifier), title: current === null ? '' :
        `Base Value ${base}; Modifier ${modifier >= 0 ? '+' : ''}${modifier}`,
        breakdown: current === null || base === null ? null : compactBreakdown(base, 0, 0, modifier) }];
    })) as Record<typeof keys[number], { boosted: boolean; title: string; breakdown: CompactBreakdown | null }>;
  });
  readonly buildDetail = computed(() => {
    const unit = this.selectedUnit();
    const details = this.statDetails()?.str;
    const totals = this.totals();
    const combat = this.combat();
    if (!unit || !details || !totals || !combat) return null;
    return buildBreakdown(Math.min(99, unit.stats.str), details.classBonus, details.assigned, details.modifier,
      combat.build - buildFromStrength(totals.str));
  });
  readonly combatRows = computed(() => {
    const stats = this.combat();
    const details = this.combatDetails();
    if (!stats || !details) return [];
    const attackLabel = !stats.armed ? 'Atk' : stats.mystical ? 'Mys' : 'Phys';
    const keys = ['attack', 'prt', 'attackSpeed', 'rsl', 'hit', 'avo', 'crit', 'ddg'] as const;
    const labels = [attackLabel, 'Prt', 'AS', 'Rsl', 'Hit', 'Avo', 'Crit', 'Ddg'];
    return keys.map((key, index) => ({ key, label: labels[index], value: stats[key] ?? '--',
      description: key === 'attack' ? SHEET_ATTACK_DESCRIPTIONS[attackLabel] : SHEET_COMBAT_DESCRIPTIONS[key],
      ...details[key] }));
  });
  readonly bld = computed(() => this.combat()?.build ?? 0);

  openPicker(): void { this.pickerQuery.set(''); this.pickerOpen.set(true); }
  closePicker(): void { this.pickerOpen.set(false); }
  selectUnit(unit: RosterUnit): void { this.selectedOid.set(unit.characterOid); this.pickerOpen.set(false); }
  item(name: string): Item | undefined { return ITEMS.find((entry) => entry.Name === name); }
  usable(item: Item): boolean { return canEquipItem(item, this.unitClass()); }
  itemIcon(item: Item): string | null {
    const skill = itemSkill(item);
    return equipmentIconUrl(item, true) ?? (skill ? skillIconUrl(skill) : null);
  }
  openSelection(kind: 'abilities' | 'arts'): void { this.rightView.set(kind); this.selectionDialog.set(kind); }
  openAssign(): void {
    (this.mountedClass() ? this.mountOpen : this.battalionOpen).set(true);
  }
  assignMount(names: string[]): void {
    const unit = this.selectedUnit();
    if (unit) this.roster.updateMount(unit.characterOid, names[0] ?? null);
    this.mountOpen.set(false);
  }
  assignBattalion(battalion: Battalion | null): void {
    const unit = this.selectedUnit();
    if (unit) this.roster.updateBattalion(unit.characterOid, battalion?.name ?? null);
    this.battalionOpen.set(false);
  }
  addItem(names: string[]): void {
    const unit = this.selectedUnit();
    if (unit) for (const name of names) this.roster.addInventoryItem(unit.characterOid, name);
    this.inventoryOpen.set(false);
  }
  toggleItem(index: number): void { const unit = this.selectedUnit(); if (unit) this.roster.toggleEquippedItem(unit.characterOid, index); }
  removeItem(index: number): void { const unit = this.selectedUnit(); if (unit) this.roster.removeInventoryItem(unit.characterOid, index); }
  equipMagic(name: string): void {
    const unit = this.selectedUnit();
    if (unit) this.roster.equipMagic(unit.characterOid, unit.equippedMagic === name ? null : name);
  }
  confirmSelection(names: string[]): void {
    const unit = this.selectedUnit();
    if (unit && this.selectionDialog() === 'arts') this.roster.updateCombatArts(unit.characterOid, names);
    if (unit && this.selectionDialog() === 'abilities') this.roster.updateAbilities(unit.characterOid, names);
    this.selectionDialog.set(null);
  }
  buyBooster(key: BoosterKey): void { const unit = this.selectedUnit(); if (unit) this.roster.buyBooster(unit.characterOid, key); }
  itemIsEquipped(unit: RosterUnit, name: string, index: number): boolean {
    return unit.equipment.includes(name) && unit.inventory.indexOf(name) === index;
  }
  equippedWeapon(unit: RosterUnit): string | null {
    return unit.equippedMagic ?? unit.equipment.find((name) => {
      const item = this.item(name);
      return item && equipmentSlot(item) === 'Weapon';
    }) ?? null;
  }
  onImageError(event: Event): void { (event.target as HTMLImageElement).hidden = true; }
  @HostListener('document:keydown.escape') onEscape(): void {
    if (this.pickerOpen()) this.closePicker();
    else if (this.boostersOpen()) this.boostersOpen.set(false);
  }
}
