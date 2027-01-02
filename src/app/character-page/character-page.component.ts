import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, HostListener, inject, linkedSignal, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs/operators';
import { AbilityCardComponent, AbilityCardEntry } from '../ability-card/ability-card.component';
import { ClassGridComponent } from '../class-grid/class-grid.component';
import { abilityIconUrl, blazeIconUrl, bloodmarkIconUrl, classIcons, equipmentIconUrl, portraitUrl, skillIconUrl, useFallbackIcon } from '../icon-links';
import combatArtData from '../data/combat-arts.json';
import { ItemCardComponent } from '../item-card/item-card.component';
import { ProjectionDialogComponent } from '../projection-dialog/projection-dialog.component';
import { battleAbilityDescriptions, battleCombatStats, canEquipItem, classAbilitiesFor, combatArtLimit, itemSkill, statTotals } from '../models/battle-loadout';
import { inGameBonus, personalBonusesAt } from '../models/bonuses';
import { EQUIPMENT_SLOTS, equipmentSlot, Item } from '../models/equipment';
import { BOOSTED_GROWTH_VARIANTS, characterKey, classDescription, classLabel, CLASS_LEVEL_CONFIGS, diffGrowth, growthTotal, Mount, SKILL_KEYS, SKILL_LABELS, SkillKey, SkillPreference, STAT_KEYS, STAT_LABELS, StatBoostAbility, StatKey, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { Ability, BASE_MOVE, blazeHpCost, buildFromStrength, chapterGrowth, InventoryEntry } from '../models/recruitment.models';
import { routeSlug } from '../models/route-slug';
import { CompactBreakdown, SHEET_ATTACK_DESCRIPTIONS, SHEET_BASIC_DESCRIPTIONS, SHEET_COMBAT_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS, SHEET_IDENTITY_DESCRIPTIONS, buildBreakdown, compactBreakdown, hasStatBonus, statBreakdown } from '../models/stat-display';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import { GrowthDataService } from '../services/growth-data.service';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import { SeoService } from '../services/seo.service';
import { SpoilerService } from '../services/spoiler.service';
import { SkillGridComponent } from '../skill-grid/skill-grid.component';
import { SkillMatrixComponent } from '../skill-matrix/skill-matrix.component';
import { SwipeDirective } from '../swipe.directive';

export type CharacterView = 'recruitment' | 'skills';
export type SheetPage = 'stats' | 'arts' | 'classes' | 'unique';

export interface SheetStat {
  key: string;
  label: string;
  value: string;
  title?: string;
  description?: string;
  breakdown?: CompactBreakdown;
  boosted?: boolean;
}

export interface SheetAbility {
  name: string;
  description: string;
  icon: string | null;
  value?: string;
  detail?: string;
}

export interface SheetItem {
  item: Item;
  equipped: boolean;
  usable: boolean;
}

const SKILL_ICON_COLORS: Record<SkillPreference, string> = { good: 'gold', neutral: 'black', bad: 'silver' };
const SHEET_STAT_KEYS: readonly StatKey[] = ['str', 'def', 'mag', 'res', 'spd', 'lck', 'dex', 'cha'];
const INVENTORY_SLOTS = 6;
const CLASS_ABILITY_SLOTS = 3;
const EQUIPPED_ABILITY_SLOTS = 5;
const BASE_CLASS = 'Noble/Commoner';
const normalizeName = (name: string) => name.replace(/[’‘]/g, "'").trim().toLowerCase();
const COMBAT_ARTS = new Map((combatArtData as AbilityCardEntry[]).map((art) => [normalizeName(art.name), art]));

@Component({
  selector: 'app-character-page',
  imports: [AbilityCardComponent, ClassGridComponent, ItemCardComponent, NgTemplateOutlet, ProjectionDialogComponent, RouterLink, SkillGridComponent, SkillMatrixComponent, StatTooltipComponent, SwipeDirective],
  templateUrl: './character-page.component.html',
  styleUrls: ['../styles/detail-cards.scss', '../styles/character-sheet.scss', '../styles/game-sheet.scss', '../styles/stat-popover.scss', './character-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CharacterPageComponent {
  readonly classDescription = classDescription;
  private readonly api = inject(GrowthDataService);
  private readonly recruitmentData = inject(RecruitmentDataService);
  private readonly spoilers = inject(SpoilerService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);
  private readonly platformId = inject(PLATFORM_ID);

  readonly views: readonly { key: CharacterView; label: string }[] = [
    { key: 'recruitment', label: 'Recruitment' },
    { key: 'skills', label: 'Skills' },
  ];
  readonly view = signal<CharacterView>('recruitment');
  readonly showGrowth = signal(false);
  readonly projectionOpen = signal(false);

  readonly abilityIconUrl = abilityIconUrl;
  readonly blazeIconUrl = blazeIconUrl;
  readonly classLabel = classLabel;
  readonly useFallbackIcon = useFallbackIcon;
  readonly identityDescriptions = SHEET_IDENTITY_DESCRIPTIONS;
  readonly hpDescription = SHEET_BASIC_DESCRIPTIONS.hp;

  private readonly units = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });
  private readonly mounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });
  private readonly statAbilities = toSignal(this.api.getStatBoostAbilities(), { initialValue: [] as StatBoostAbility[] });

  readonly routeKey = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id') ?? '')),
    { initialValue: '' },
  );

  readonly unit = computed(() => {
    const key = this.routeKey();
    return /^\d+$/.test(key)
      ? this.units().find((unit) => unit.id === Number(key)) ?? null
      : this.units().find((unit) => routeSlug(unit.name) === key) ?? null;
  });

  readonly unitId = computed(() => this.unit()?.id ?? NaN);

  readonly adjacentUnits = computed(() => {
    const current = this.unit();
    const canonical = this.units().find((unit) => unit.name === characterKey(current?.name ?? '')) ?? current;
    const list = this.api.pickableUnits(this.spoilers.filterKeeping(this.units(), canonical?.id));
    const index = list.findIndex((unit) => unit.id === canonical?.id);

    return {
      previous: index > 0 ? list[index - 1] : null,
      next: index >= 0 && index < list.length - 1 ? list[index + 1] : null,
    };
  });

  readonly recruitment = computed(() => {
    const unit = this.unit();
    return unit ? this.recruitmentData.forUnit(unit.name) : null;
  });

  readonly routes = computed(() => this.recruitment()?.routes.filter((route) => route.chapters.length > 0) ?? []);

  readonly activeRouteKey = linkedSignal<readonly { key: string }[], string | null>({
    source: this.routes,
    computation: (routes, previous) =>
      routes.find((route) => route.key === previous?.value)?.key ?? routes[0]?.key ?? null,
  });

  readonly activeRoute = computed(
    () => this.routes().find((route) => route.key === this.activeRouteKey()) ?? null,
  );

  readonly selectedChapter = linkedSignal(() => this.activeRoute()?.chapters[0]?.chapter ?? null);

  readonly chapter = computed(
    () => this.activeRoute()?.chapters.find((chapter) => chapter.chapter === this.selectedChapter()) ?? null,
  );

  readonly chapterSteps = computed(() => {
    const chapters = this.activeRoute()?.chapters ?? [];
    const index = chapters.findIndex((chapter) => chapter.chapter === this.selectedChapter());

    return {
      previous: index > 0 ? chapters[index - 1] : null,
      next: index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null,
    };
  });

  readonly pages = computed(() => [
    { key: 'stats' as const, label: 'Stats' },
    { key: 'arts' as const, label: 'C.Arts/Magic' },
    { key: 'classes' as const, label: 'Class' },
    ...(this.recruitment()?.blaze ? [{ key: 'unique' as const, label: 'Unique Abilities' }] : []),
  ]);

  readonly page = linkedSignal<readonly { key: SheetPage }[], SheetPage>({
    source: this.pages,
    computation: (pages, previous) => pages.some((page) => page.key === previous?.value) ? previous!.value : 'stats',
  });

  readonly pageLabel = computed(() => this.pages().find((page) => page.key === this.page())?.label ?? '');

  readonly portraitFailed = linkedSignal({ source: () => this.unit()?.name, computation: () => false });

  readonly portrait = computed(() => {
    const name = this.unit()?.name;
    return name && !this.portraitFailed() ? portraitUrl(name) : null;
  });

  readonly blazeArts = computed<readonly AbilityCardEntry[]>(() => {
    const blaze = this.recruitment()?.blaze;
    if (!blaze) return [];
    const sheet = this.chapterView();
    const hp = sheet && sheet.chapter.stats.hp > 0 ? sheet.hp : null;

    return blaze.arts.map((art, id) => ({
      id,
      name: art.name,
      description: art.description,
      isCombatArt: true,
      icon: blazeIconUrl(blaze.type?.name),
      effectiveTypes: art.effectiveType,
      headingStat: art.hpCost ? { label: 'HP Cost', value: blazeHpCost(art.hpCost, hp), hideLabel: true } : null,
      statColumns: [
        [
          art.atk || art.damageType ? { label: art.damageType || 'Atk', value: art.atk || '--' } : null,
          art.hit ? { label: 'Hit', value: art.hit } : null,
          art.crit ? { label: 'Crit', value: art.crit } : null,
          art.range ? { label: 'Rng', value: art.range } : null,
        ],
        [
          art.blazeCost ? { label: 'Blaze', value: art.blazeCost } : null,
          art.req ? { label: 'Req', value: art.req } : null,
          art.levelGained && art.levelGained !== '--' ? { label: 'Lv', value: art.levelGained } : null,
        ],
      ],
    }));
  });

  readonly personalAbility = computed<SheetAbility | null>(() => {
    const ability = this.recruitment()?.personalAbility;
    return ability ? { ...ability, icon: abilityIconUrl(ability.name) } : null;
  });

  readonly bloodmarks = computed<readonly SheetAbility[]>(() =>
    (this.recruitment()?.bloodmarks ?? []).map((mark) => ({ ...mark, icon: bloodmarkIconUrl(mark.name) })),
  );

  readonly chapterView = computed(() => {
    const chapter = this.chapter();
    const unit = this.unit();

    if (!chapter || !unit) {
      return null;
    }

    const unitClass = this.classes().find((candidate) => candidate.name === chapter.className) ?? null;
    const classMountType = this.api.mountTypeOfClass(chapter.className);
    const entries = (label: string) =>
      (chapter.inventory.find((group) => group.label === label)?.entries ?? []).filter(
        (entry): entry is InventoryEntry & { item: Item } => !!entry.item,
      );
    const weapons = entries('Weapons');
    const carried = [...weapons, ...entries('Items')];
    const weapon = weapons.find((entry) => canEquipItem(entry.item, unitClass))?.item ?? null;
    const magicUsable = (item: Item) => {
      const skill = itemSkill(item);
      return !!skill && !!unitClass?.skills[skill];
    };
    const attackMagic = entries('Black Magic').map(({ item }) => ({ item, equipped: false, usable: magicUsable(item) }));
    const assistMagic = entries('White Magic').map(({ item }) => ({ item, equipped: false, usable: magicUsable(item) }));
    const spell = weapon ? null : attackMagic.find((magic) => magic.usable)?.item ?? null;
    const gear = new Map<string, Item>();
    for (const { item } of carried) {
      const slot = equipmentSlot(item);
      const listed = EQUIPMENT_SLOTS.some((candidate) => candidate.toLowerCase() === item.WeaponType.toLowerCase());
      if (listed && slot !== 'Weapon' && !gear.has(slot)) gear.set(slot, item);
    }
    const equippedItems = [weapon ?? spell, ...gear.values()].filter((item): item is Item => !!item);
    const equipment = equippedItems.map((item) => item.Name);
    const equippedOnce = new Set<Item>();
    const items: SheetItem[] = carried.map(({ item }) => {
      const equipped = equippedItems.includes(item) && !equippedOnce.has(item);
      if (equipped) equippedOnce.add(item);
      return { item, equipped, usable: canEquipItem(item, unitClass) };
    });

    const classAbilities = classAbilitiesFor(unitClass);
    const activeNames = new Set([...chapter.equippedAbilities, ...classAbilities].map((ability) => ability.name));
    const bonus = inGameBonus(unit.name, chapter.level, unitClass, null, null, {
      equipment,
      abilities: this.statAbilities().filter((ability) => activeNames.has(ability.name)),
      weapon: null,
      battalion: null,
      excludeAttackOnlyPersonal: true,
    });
    const totals = statTotals(chapter.stats, bonus);
    const personalBonuses = personalBonusesAt(unit.name, chapter.level);
    const personalBoost = (stat: 'bld' | 'mov') =>
      personalBonuses.reduce((sum, entry) => sum + (entry.boosts[stat] ?? 0), 0);
    const personal = this.recruitment()?.personalAbility;
    const combat = battleCombatStats(totals, equipment, [
      ...battleAbilityDescriptions([...activeNames]),
      ...(personal ? [{ description: personal.description, excludeBuild: true }] : []),
    ], unitClass, buildFromStrength(totals.str) + personalBoost('bld'));
    const classTotals = statTotals(chapter.stats, toGrowth(unitClass?.bonusStats ?? null));
    const baseline = battleCombatStats(classTotals, equipment, [], unitClass, buildFromStrength(classTotals.str), false);

    const statRow = (stat: StatKey): SheetStat => {
      const base = Math.min(99, chapter.stats[stat]);
      const classBonus = unitClass?.bonusStats[stat] ?? 0;
      const modifier = bonus[stat] - classBonus;
      return {
        key: stat, label: STAT_LABELS[stat], value: String(totals[stat]),
        title: statBreakdown(base, classBonus, 0, modifier, base + classBonus + modifier < 0),
        description: SHEET_BASIC_DESCRIPTIONS[stat],
        breakdown: compactBreakdown(base, classBonus, 0, modifier, '', base + classBonus + modifier < 0),
        boosted: hasStatBonus(modifier),
      };
    };
    const combatRow = (key: 'attack' | 'prt' | 'attackSpeed' | 'rsl' | 'hit' | 'avo' | 'crit' | 'ddg' | 'build' | 'rating', label: string): SheetStat => {
      const current = combat[key] as number | null;
      const base = baseline[key] as number | null;
      const modifier = current !== null && base !== null ? current - base : 0;
      return {
        key, label, value: current === null ? '--' : String(current), boosted: hasStatBonus(modifier),
        title: current === null ? undefined : `Base Value ${base}; Modifier ${modifier >= 0 ? '+' : ''}${modifier}`,
        description: key === 'build' ? SHEET_IDENTITY_DESCRIPTIONS.bld : key === 'attack'
          ? SHEET_ATTACK_DESCRIPTIONS[!combat.armed ? 'Atk' : combat.mystical ? 'Mys' : 'Phys'] : SHEET_COMBAT_DESCRIPTIONS[key],
        breakdown: current === null || base === null ? undefined : key === 'build'
          ? buildBreakdown(chapter.stats.str, unitClass?.bonusStats.str ?? 0, 0, bonus.str - (unitClass?.bonusStats.str ?? 0),
            combat.build - buildFromStrength(totals.str))
          : compactBreakdown(base, 0, 0, modifier),
      };
    };

    const { rows: growthRows, total: growthTotalValue } = this.growthRows(unit, unitClass, classMountType);

    const sheetAbility = (ability: Ability): SheetAbility => ({ ...ability, icon: abilityIconUrl(ability.name) });
    const combatArts = (chapter.inventory.find((group) => group.label === 'Combat Arts')?.entries ?? [])
      .map((art, id): AbilityCardEntry => {
        const catalog = COMBAT_ARTS.get(normalizeName(art.name));
        const numeric = (value: string | undefined) => value ? Number(value) : null;
        return {
          id,
          name: catalog?.name ?? art.name,
          description: catalog?.description || art.description,
          isCombatArt: true,
          category: catalog?.category ?? art.values['Type'],
          cost: catalog?.cost ?? numeric(art.values['Cost']),
          mt: catalog?.mt ?? art.values['Mt'] ?? null,
          hit: catalog?.hit ?? art.values['Hit'] ?? null,
          crit: catalog?.crit ?? art.values['Crit'] ?? null,
          range: catalog?.range ?? art.values['Rng'] ?? null,
        };
      });
    const classIcon = classIcons(classLabel(chapter.className, unit)).find((icon) => icon.label === unit.gender)?.src ?? null;

    return {
      chapter,
      unitClass,
      className: classLabel(chapter.className, unit),
      classIcon,
      hp: totals.hp,
      hpDetail: statRow('hp'),
      mov: BASE_MOVE + (unitClass?.bonusStats.mov ?? 0) + personalBoost('mov'),
      movBoosted: personalBoost('mov') > 0,
      movBreakdown: compactBreakdown(BASE_MOVE, unitClass?.bonusStats.mov ?? 0, 0, personalBoost('mov')),
      build: combatRow('build', 'Bld'),
      rating: combatRow('rating', 'Rating'),
      combat: [
        combatRow('attack', !combat.armed ? 'Atk' : combat.mystical ? 'Mys' : 'Phys'),
        combatRow('prt', 'Prt'),
        combatRow('attackSpeed', 'AS'),
        combatRow('rsl', 'Rsl'),
        combatRow('hit', 'Hit'),
        combatRow('avo', 'Avo'),
        combatRow('crit', 'Crit'),
        combatRow('ddg', 'Ddg'),
        { key: 'range', label: 'Rng', value: combat.range, description: SHEET_COMBAT_DESCRIPTIONS.range, breakdown: compactBreakdown(combat.range) },
      ],
      stats: SHEET_STAT_KEYS.map(statRow),
      growth: growthRows,
      growthTotal: growthTotalValue,
      equipped: (weapon ?? spell) ? { item: (weapon ?? spell)!, equipped: true, usable: true } : null,
      items,
      emptyItemSlots: Array.from({ length: Math.max(0, INVENTORY_SLOTS - items.length) }, (_, index) => index),
      attackMagic,
      assistMagic,
      combatArts: padded(combatArts, Math.max(combatArtLimit(unitClass), combatArts.length)),
      classAbilities: padded(classAbilities.map(sheetAbility), Math.max(CLASS_ABILITY_SLOTS, classAbilities.length)),
      equippedAbilities: padded(chapter.equippedAbilities.map(sheetAbility),
        Math.max(EQUIPPED_ABILITY_SLOTS, chapter.equippedAbilities.length)),
      skillRanks: SKILL_KEYS.filter((skill) => chapter.skillRanks[skill]).map((skill) => ({
        key: skill,
        label: SKILL_LABELS[skill],
        value: chapter.skillRanks[skill]!,
        preference: unit.skillPreference[skill],
        usable: !!unitClass && (unitClass.skills[skill] || (skill === 'authority' && classMountType === 'None')),
      })),
    };
  });

  readonly fallbackView = computed(() => {
    const unit = this.unit();
    if (!unit || this.routes().length > 0) return null;

    const unitClass = this.classes().find((candidate) => candidate.name === BASE_CLASS) ?? null;
    const className = classLabel(BASE_CLASS, unit);
    const personalMov = personalBonusesAt(unit.name, 1).reduce((sum, entry) => sum + (entry.boosts.mov ?? 0), 0);
    const { rows, total } = this.growthRows(unit, unitClass, this.api.mountTypeOfClass(BASE_CLASS));
    const classAbilities = classAbilitiesFor(unitClass).map((ability) => ({ ...ability, icon: abilityIconUrl(ability.name) }));

    return {
      className,
      classIcon: classIcons(className).find((icon) => icon.label === unit.gender)?.src ?? null,
      mov: BASE_MOVE + (unitClass?.bonusStats.mov ?? 0) + personalMov,
      movBoosted: personalMov > 0,
      movBreakdown: compactBreakdown(BASE_MOVE, unitClass?.bonusStats.mov ?? 0, 0, personalMov),
      growth: rows,
      growthTotal: total,
      classAbilities: padded(classAbilities, Math.max(CLASS_ABILITY_SLOTS, classAbilities.length)),
    };
  });

  readonly projectionUnit = computed(() => {
    const unit = this.unit();
    return unit ? this.api.withGrowthBonus(unit) : null;
  });

  constructor() {
    effect(() => {
      const unit = this.unit();
      if (!unit) return;
      const slug = routeSlug(unit.name);
      this.seo.set(unit.name, `/characters/${slug}`, `${unit.name} recruitment stats, combat stats, abilities, skills, and projected stats.`);
      if (isPlatformBrowser(this.platformId) && /^\d+$/.test(this.routeKey())) {
        void this.router.navigate(['/characters', slug], { replaceUrl: true });
      }
    });
  }

  @HostListener('document:keydown', ['$event'])
  onArrowKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const busy = target?.closest('input, textarea, select, [contenteditable="true"], [role="tab"], [role="dialog"]');

    if (busy || event.defaultPrevented || this.projectionOpen() || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && this.view() === 'recruitment') {
      const { previous, next } = this.chapterSteps();
      const step = event.key === 'ArrowLeft' ? previous : next;
      if (step) {
        event.preventDefault();
        this.selectedChapter.set(step.chapter);
      }
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const { previous, next } = this.adjacentUnits();
      const step = event.key === 'ArrowUp' ? previous : next;
      if (step) {
        event.preventDefault();
        void this.router.navigate(['/characters', routeSlug(step.name)]);
      }
    }
  }

  routeSlug(name: string): string {
    return routeSlug(name);
  }

  selectView(view: CharacterView): void {
    this.view.set(view);
  }

  stepCharacter(direction: -1 | 1): void {
    const adjacent = this.adjacentUnits();
    const unit = direction < 0 ? adjacent.previous : adjacent.next;
    if (unit) void this.router.navigate(['/characters', routeSlug(unit.name)]);
  }

  selectRoute(key: string): void {
    this.activeRouteKey.set(key);
  }

  selectChapter(value: string | number): void {
    this.selectedChapter.set(Number(value));
  }

  stepChapter(direction: -1 | 1): void {
    const step = direction < 0 ? this.chapterSteps().previous : this.chapterSteps().next;
    if (step) this.selectedChapter.set(step.chapter);
  }

  selectPage(page: SheetPage): void {
    this.page.set(page);
  }

  stepPage(direction: -1 | 1): void {
    const pages = this.pages();
    const index = pages.findIndex((page) => page.key === this.page());
    this.page.set(pages[(index + direction + pages.length) % pages.length].key);
  }

  itemIcon(item: Item): string | null {
    const skill = itemSkill(item);
    return equipmentIconUrl(item, true) ?? (skill ? skillIconUrl(skill) : null);
  }

  onImageError(event: Event): void {
    (event.target as HTMLImageElement).hidden = true;
  }

  skillIcon(skill: SkillKey, preference: SkillPreference): string {
    return `icons/skills/${SKILL_ICON_COLORS[preference]}/${skill}.svg`;
  }

  private growthRows(unit: Unit, unitClass: UnitClass | null, mountType: ReturnType<GrowthDataService['mountTypeOfClass']>) {
    const { growthUnit, baseUnit } = this.growthUnitsFor(unit);
    const growth = unitClass ? chapterGrowth(growthUnit, unitClass, mountType, this.mounts()) : null;
    const bonus = baseUnit ? diffGrowth(toGrowth(growthUnit), toGrowth(baseUnit)) : null;
    const config = unitClass ? CLASS_LEVEL_CONFIGS[unitClass.name] : null;
    const row = (stat: StatKey): SheetStat => {
      const value = growth?.growth[stat] ?? 0;
      const extra = bonus?.[stat] ?? 0;
      const base = (baseUnit ?? growthUnit)[stat];
      const classBonus = (unitClass?.[stat] ?? 0) + (config?.bonuses[config.defaultLevel]?.[stat] ?? 0);
      const assigned = value - base - classBonus - extra;
      return {
        key: stat, label: STAT_LABELS[stat], value: String(value), boosted: hasStatBonus(extra),
        title: extra !== 0 ? `Base: ${value - extra}% + Bonus: ${extra}%` : undefined,
        description: SHEET_GROWTH_DESCRIPTIONS[stat],
        breakdown: compactBreakdown(base, classBonus, assigned, extra, '%'),
      };
    };

    return {
      rows: growth ? [row('hp'), ...SHEET_STAT_KEYS.map(row)] : [],
      total: growth ? growthTotal(growth.growth) : null,
    };
  }

  private growthUnitsFor(unit: Unit): { growthUnit: Unit; baseUnit: Unit | null } {    const key = characterKey(unit.name);
    const boosted = this.units().find((candidate) => candidate.name === BOOSTED_GROWTH_VARIANTS[key]);
    const base = this.units().find((candidate) => candidate.name === key);

    return boosted && base ? { growthUnit: boosted, baseUnit: base } : { growthUnit: unit, baseUnit: null };
  }
}

function padded<T>(entries: readonly T[], slots: number): (T | null)[] {
  return [...entries, ...Array.from({ length: Math.max(0, slots - entries.length) }, () => null)];
}
