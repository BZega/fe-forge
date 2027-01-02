import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, NgZone, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { BranchMode, ExamDialogComponent, FloorSuggestion } from '../exam-dialog/exam-dialog.component';
import { ClassAction, ClassActionDialogComponent } from '../class-action-dialog/class-action-dialog.component';
import { ClassGridComponent } from '../class-grid/class-grid.component';
import { ExamLevelDialogComponent } from '../exam-level-dialog/exam-level-dialog.component';
import { PickerDialogComponent, PickerGroup, PickerItem } from '../picker-dialog/picker-dialog.component';
import { classUnlockLevel, snapRank } from '../class-plan/class-plan.component';
import { examUnlockLevel, isGuaranteedExamClass } from '../models/class-levels';
import { canReceiveClassFloor } from '../models/character-restrictions';
import { PlanStep } from '../class-plan/class-plan.component';
import { ProjectionDialogComponent } from '../projection-dialog/projection-dialog.component';
import { DEFAULT_PROJECTION_OPTIONS, ProjectionActual, ProjectionStart } from '../projection-start-dialog/projection-start-dialog.component';
import { ProjectionSaveStorageService } from '../services/projection-save-storage.service';
import { BASE_MOVE, blazeHpCost, buildFromStrength, classLevelGate, levelUpGrowth, RecruitmentChapter, SIGNATURE_MOUNTS } from '../models/recruitment.models';
import { Battalion, BATTALION_TYPE_ORDER, CLASS_LEVEL_CONFIGS, MAX_BASE_STATS, meetsSkillRank } from '../models/growth.models';
import { isMountedClass } from '../models/bonuses';
import { AbilityBonusStatKey, abilitiesFor, abilityBoosts, baseStatsOf, bondLevelOf, characterKey, ClassAbility, classLabel, CLASS_RANK_ORDER, ClassRank, DEFAULT_MOUNT_BOND_LEVEL, GrowthRates, isEquippedMount, MAX_EQUIPPED_ABILITIES, Mount, MountBondLevel, mountBonusAt, mountGrowthAt, SKILL_KEYS, SKILL_LABELS, SKILL_RANKS, SkillKey, SkillRank, SkillRanks, STAT_KEYS, STAT_LABELS, StatBoostAbility, StatKey, sumGrowth, toGrowth, Unit, UnitClass, WeaponKey, ZERO_GROWTH } from '../models/growth.models';
import { abilitiesAt, abilityAt, abilityLock, blazeBonusOf, capAssignedModifier, MAX_EXTRA_BONUS, personalBonusesAt, statAbilityPickerGroups, usesWeapon } from '../models/bonuses';
import { estimateRoll, MAX_UNRELIABLE_GAINS, MIN_READINGS_TO_FILL, RollBounds, rollBounds, RollEstimate, RollObservation, UNKNOWN_ROLL } from '../models/seed-roll';
import { CURRENT_SAVE_VERSION, DeterministicSettings, migrateSave, newSaveId, SeedMapSnapshot, SeedSave } from '../models/seed-save';
import { DeterministicExamResult, parseSeed, rollPercent, simulateExam } from '../models/deterministic-growth';
import { AutoSeedFinder, SEED_FINDER_OPTIONS } from '../experimental-mapper/auto-seed-finder';
import { DEFAULT_SETTINGS, DeterministicTimeline, predictedMarks } from '../experimental-mapper/deterministic-timeline';
import { RngDetails, RngDetailsDialogComponent } from '../experimental-mapper/rng-details-dialog.component';
import { SeedNoticeDialogComponent } from '../experimental-mapper/seed-notice-dialog.component';
import { SeedRetryDialogComponent } from '../experimental-mapper/seed-retry-dialog.component';
import { GrowthOptimizerDialogComponent } from '../growth-optimizer/growth-optimizer-dialog.component';
import type { OptimizerContext } from '../growth-optimizer/optimizer-timeline';
import { SearchableSelectComponent, SelectItemGroup } from '../searchable-select/searchable-select.component';
import { HelpDialogComponent } from '../help-dialog/help-dialog.component';
import { SeedRngDialogComponent, RngRow, RngSection } from '../seed-rng-dialog/seed-rng-dialog.component';
import { SeedTimelineComponent } from '../seed-timeline/seed-timeline.component';
import { CharacterInfoComponent } from '../character-info/character-info.component';
import { CharacterDetailComponent } from '../character-detail/character-detail.component';
import type { SummaryBloodmark, SummaryTotal } from '../character-info/character-info.component';
import { GrowthDataService } from '../services/growth-data.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { SeedSerializerService } from '../services/seed-serializer.service';
import { SpoilerService } from '../services/spoiler.service';
import { ALWAYS_AVAILABLE_CLASS, availableClassIds, effectiveClassId, ExamDraft, InlineExam, MAX_LEVEL, MIN_LEVEL, rowSwitchesTo, SeedComparator, SeedMap, SeedMapperStateService, SeedMarkUpdate, SeedRow, SeedSearchLevelRef, SeedSection } from '../services/seed-mapper-state.service';
import { EquipmentDialogComponent } from '../equipment-dialog/equipment-dialog.component';
import { BattalionDialogComponent } from '../battalion-dialog/battalion-dialog.component';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { DeleteSavesDialogComponent } from '../delete-saves-dialog/delete-saves-dialog.component';
import { EquipmentSlot, equippedItems, equipmentSlot, equipmentWeapon, isAttackMagic, isUniversalSpell, itemBonusDescription, itemBoosts, Item, ITEMS, MAX_INVENTORY_ITEMS } from '../models/equipment';
import { abilityIconUrl, battalionIconUrl, blazeIconUrl, bloodmarkIconUrl, classIcons, combatArtIconUrl, equipmentIconUrl, mountIconUrl, portraitUrl, skillIconUrl } from '../icon-links';
import { battleAbilityDescriptions, battleCombatStats, canEquipItem, classAbilitiesFor, combatArtLimit, isWeaponCombatArt, itemRankRequirement, itemSkill, LearnedMagic, learnedMagic, learnedOptions, skillEntryAvailable, upgradePersonalAbilities, upgradeSkillAbilities, weaponCombatArtSkill } from '../models/battle-loadout';
import { abilityFamily } from '../models/ability-family';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import { AbilityCardComponent, AbilityCardEntry } from '../ability-card/ability-card.component';
import { MountDialogComponent } from '../mount-dialog/mount-dialog.component';
import combatArtData from '../data/combat-arts.json';
import { CompactBreakdown, SHEET_ATTACK_DESCRIPTIONS, SHEET_BASIC_DESCRIPTIONS, SHEET_COMBAT_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS, SHEET_IDENTITY_DESCRIPTIONS, buildBreakdown, compactBreakdown, growthBreakdown, hasStatBonus, statBreakdown } from '../models/stat-display';
import { LevelEntryDialogComponent, LevelEntryRow } from '../level-entry-dialog/level-entry-dialog.component';
import { StatBoosterDialogComponent } from '../stat-booster-dialog/stat-booster-dialog.component';
import { BoosterCounts, BoosterEntry, boosterStats, sumBoosters } from '../models/stat-boosters';
import { boosterUsage } from '../services/seed-mapper-state.service';
import { SiteFooterComponent } from '../site-footer/site-footer.component';
import { SavePlanChoice, SavePlanDialogComponent } from '../save-plan-dialog/save-plan-dialog.component';
import { MobileLayoutService } from '../services/mobile-layout.service';

interface PendingAction {
  kind: 'load' | 'upload' | 'overwrite' | 'delete' | 'reset' | 'mode' | 'delete-multiple' | 'cancel-delete-multiple' | 'setup-source' | 'recruitment' | 'unit';
  save?: SeedSave;
  file?: File;
  ids?: string[];
  source?: SetupSource;
  recruitment?: RecruitmentSelection;
  unitId?: number | null;
  planner?: boolean;
  message: string;
}

type SetupSource = 'manual' | 'recruited' | 'saved';
interface RecruitmentSelection {
  unitId: number;
  routeKey: string;
  chapter: number;
}

interface RowPosition {
  slot: number;
  level: number;
}

export interface SectionView {
  section: SeedSection;
  title: string;
  classId: number | null;
  mount: Mount | null;
  mountLevel: number | null;
  growth: GrowthRates;
  parentTitle: string | null;
  exam: { slot: number; level: number } | null;
  reclass: boolean;
  firstSlot: number;
  firstLevel: number;
  previewExamRowIndex?: number;
  previewMountRowIndex?: number;
}

export interface EffectiveRow {
  marks: GrowthRates;
  auto: Record<StatKey, boolean>;
}

interface TaggedObservation extends RollObservation {
  examOf: number | null;
}

export interface LevelUpTotal {
  key: StatKey;
  label: string;
  value: number;
  levelUps: number;
  boosters: number;
  abilities: number;
  title: string;
  boosted: boolean;
}

export interface StatTotal {
  value: number | null;
  baseValue: number | null;
  appliedClassBonus: number | null;
  appliedNonClassBonus: number | null;
  gained: number;
  classBonus: number;
  versus: string | null;
  mountBonus: number;
  mountSource: string | null;
  battalionSource: string | null;
  shownClassBonus: number;
  assignedBonus: number;
  modifierBonus: number;
  abilityBonus: number;
  abilitySources: string[];
  capped: number;
  floorBoost: number;
  includesBoosters?: boolean;
}

interface SectionStart {
  gains: GrowthRates;
  floorBoosts: GrowthRates;
  examBoost: GrowthRates;
}

interface Progress {
  gains: GrowthRates;
  floorBoosts: GrowthRates;
}

interface SectionProgress {
  start: SectionStart;
  after: Progress[];
  boosts: GrowthRates[];
}

const NO_START: SectionStart = {
  gains: ZERO_GROWTH,
  floorBoosts: ZERO_GROWTH,
  examBoost: ZERO_GROWTH,
};

type PickerDialogState = { kind: 'classes' } | { kind: 'abilities'; sectionId: number };

interface PickerConfig {
  title: string;
  context: string;
  groups: PickerGroup[];
  selected: string[];
  max: number | null;
  weaponNeeded?: boolean;
}

interface ExamDialogState {
  title: string;
  context: string;
  classGroups: SelectItemGroup[];
  floorSuggestions: FloorSuggestion[];
  reclassGroups: SelectItemGroup[];
  initial: { classId: number | null; chance: number; passed: boolean; keepClass?: boolean } | null;
  initialMode: BranchMode;
  canSwitchMode: boolean;
  strBounds: RollBounds;
  /** Experimental view: the seed's exam result for a success rate at this exam's slot. */
  predictExam: ((chance: number) => DeterministicExamResult) | null;
  level: number;
  parentId: number;
  afterRowId: number | null;
  sectionId: number | null;
  reclassRowId: number | null;
  inline: boolean;
  branch?: boolean;
  branchSourceId?: number;
  sheetClassAction?: { sectionId: number; level: number };
}

export interface SummaryProfile {
  className: string;
  classIcon: string | null;
  portrait: string | null;
  unitName: string | null;
  mov: number | null;
  movTitle: string;
  movBoosted: boolean;
  bld: number | null;
  bldBoosted: boolean;
  identityDetails: Record<'hp' | 'mov' | 'bld', { description: string; breakdown?: CompactBreakdown }>;
  companion: { label: string; value: string; inactive: boolean; title: string; icon: string | null };
}

const STR_INDEX = STAT_KEYS.indexOf('str');
const SHEET_STAT_KEYS: readonly StatKey[] = ['str', 'def', 'mag', 'res', 'spd', 'lck', 'dex', 'cha'];
type SheetCombatKey = 'attack' | 'prt' | 'attackSpeed' | 'rsl' | 'hit' | 'avo' | 'crit' | 'ddg' | 'range' | 'rating';
const CLASS_ABILITY_SLOTS = 3;
const SHEET_PAGES = [
  { key: 'stats', label: 'Stats' },
  { key: 'arts', label: 'C.Arts/Magic' },
  { key: 'classes', label: 'Class' },
  { key: 'unique', label: 'Unique Abilities' },
] as const;
export type MapperSheetPage = (typeof SHEET_PAGES)[number]['key'];
/** Tabs of the collapsed summary, modeled on the in-game status screen. */
const SUMMARY_TABS = [
  { key: 'table', label: 'Stats' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'magic', label: 'Magic' },
  { key: 'abilities', label: 'Abilities' },
  { key: 'combatArts', label: 'Combat Arts' },
  { key: 'skills', label: 'Skill Lv' },
  { key: 'blaze', label: 'Blaze' },
] as const;
export type SummaryTab = (typeof SUMMARY_TABS)[number]['key'];
/** Shown on the summary's unit card, like the in-game status screen; the rest sit under the stat table. */
const IDENTITY_COMBAT_KEYS: readonly string[] = ['attack', 'hit', 'prt', 'rsl'];

export interface AbilityPoolEntry {
  name: string;
  description: string;
  kind: 'skill' | 'mastery' | 'character';
  locked?: string;
  category?: string;
}

export interface MapperSheetStat {
  key: string;
  label: string;
  value: string;
  title?: string;
  description: string;
  breakdown?: CompactBreakdown;
  boosted?: boolean;
}

function padded<T>(entries: readonly T[], slots: number): (T | null)[] {
  return [...entries, ...Array.from({ length: Math.max(0, slots - entries.length) }, () => null)];
}

const SHORT_SLOT_LABELS: Readonly<Record<EquipmentSlot, string>> = {
  Weapon: 'Wpn', Shield: 'Shld', Mask: 'Mask', Staff: 'Stf', Outfit: 'Outfit', Headpiece: 'Head', Accessory: 'Acc',
};

const NO_ROLLS: RollEstimate[] = STAT_KEYS.map(() => estimateRoll([]));
/** Save, load and delete confirmations clear themselves so they don't keep taking up space. */
export const STATUS_DISMISS_MS = 6000;

@Component({
  selector: 'app-seed-mapper-page',
  imports: [
    AbilityCardComponent,
    ClassActionDialogComponent,
    ClassGridComponent,
    DatePipe,
    BattalionDialogComponent,
    CharacterDetailComponent,
    CharacterInfoComponent,
    ConfirmDialogComponent,
    DeleteSavesDialogComponent,
    ExamDialogComponent,
    ExamLevelDialogComponent,
    EquipmentDialogComponent,
    MountDialogComponent,
    GrowthOptimizerDialogComponent,
    HelpDialogComponent,
    LevelEntryDialogComponent,
    NgTemplateOutlet,
    PickerDialogComponent,
    ProjectionDialogComponent,
    SearchableSelectComponent,
    SeedRngDialogComponent,
    SeedNoticeDialogComponent,
    SeedRetryDialogComponent,
    RngDetailsDialogComponent,
    SavePlanDialogComponent,
    SeedTimelineComponent,
    SiteFooterComponent,
    StatBoosterDialogComponent,
  ],
  templateUrl: './seed-mapper-page.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/game-sheet.scss', '../styles/stat-popover.scss',
    '../styles/selection-tabs.scss', './seed-mapper-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.--mapper-header-height]': '(summaryScrolls() || !betaView() || sheetExpanded() ? 0 : headerHeight() - identityOffset()) + "px"',
    '[style.--mapper-legacy-header-height]': '(summaryScrolls() || (betaView() && sheetExpanded()) ? 0 : headerHeight() - identityOffset()) + "px"',
    '[style.--mapper-identity-offset]': 'identityOffset() + "px"',
    '[class.beta-view]': 'betaView()',
    '[class.experimental-view]': 'experimental',
    '[class.summary-scrolls]': 'summaryScrolls()',
    '[class.keyboard-adjusting]': 'betaView() && keyboardAdjusting()',
    '[class.gain-hop-clock]': 'animatedLevelKey() !== null',
    '(dropdownkeyboardwillopen)': 'onDropdownKeyboardWillOpen($event)',
    '(dropdownkeyboardchange)': 'onDropdownKeyboardChange($event)',
  },
})
export class SeedMapperPageComponent {
  private readonly api = inject(GrowthDataService);
  private readonly state = inject(SeedMapperStateService);
  private readonly storage = inject(SeedSaveStorageService);
  private readonly serializer = inject(SeedSerializerService);
  private readonly spoilers = inject(SpoilerService);
  private readonly recruitmentData = inject(RecruitmentDataService);
  private readonly destroyRef = inject(DestroyRef);
  get experimental(): boolean {
    return this.betaView();
  }
  readonly deterministic = new DeterministicTimeline(this);
  readonly rngDetails = signal<RngDetails | null>(null);
  readonly animatedLevelKey = signal<string | null>(null);
  readonly rngFixError = signal<string | null>(null);
  readonly seedFinder = new AutoSeedFinder(this.deterministic, this, inject(SEED_FINDER_OPTIONS, { optional: true }) ?? {});
  readonly retryingSeed = signal(false);
  readonly seedRetryError = signal<string | null>(null);
  readonly seedCleared = signal(false);
  readonly seedLocked = computed(() => this.experimental && this.seedMap().seedPopulated);
  readonly needsSeedCheck = computed(() => this.experimental && !this.seedMap().seedPopulated
    && parseSeed(this.seedMap().seedFound) !== null);
  readonly hasFoundSeed = computed(() => this.experimental
    && (this.deterministic.settings().seed !== null || parseSeed(this.seedMap().seedFound) !== null));
  private checkedSave: { id: string; data: string } | null = null;
  private readonly zone = inject(NgZone);
  readonly seedMap = this.state.seedMap;
  readonly saves = this.storage.saves;
  readonly changeCount = this.state.changeCount;
  readonly loadedSave = this.state.loadedSave;
  readonly status = signal<string | null>(null);
  readonly statKeys = STAT_KEYS;
  readonly sheetGrowthStatKeys: readonly StatKey[] = ['hp', ...SHEET_STAT_KEYS];
  readonly sheetGrowthDescriptions = SHEET_GROWTH_DESCRIPTIONS;
  readonly classLabel = classLabel;
  readonly summaryShowsGrowth = signal(false);
  readonly sheetExpanded = signal(false);
  readonly sheetPage = signal<MapperSheetPage>('stats');
  readonly summaryTab = signal<SummaryTab>('table');
  readonly sheetGrowth = signal(false);
  readonly sheetPicker = signal<'abilities' | 'arts' | null>(null);
  readonly sheetMountTarget = signal<{ sectionId: number; rowId: number | null; level: number } | null>(null);
  readonly sheetMountContext = computed(() => {
    const target = this.sheetMountTarget();
    const view = target && this.sectionViews().find((candidate) => candidate.section.id === target.sectionId);
    if (!target || !view) return null;
    const rowIndex = target.rowId === null ? -1 : view.section.rows.findIndex((row) => row.id === target.rowId);
    if (target.rowId !== null && rowIndex < 0) return null;
    return { view, rowIndex, level: target.level, shared: view.section.id !== this.focusedTimeline()?.section.id };
  });
  readonly abilityIconUrl = abilityIconUrl;
  readonly blazeIconUrl = blazeIconUrl;
  readonly bloodmarkIconUrl = bloodmarkIconUrl;
  readonly classAbilitiesFor = classAbilitiesFor;
  readonly combatArtLimit = combatArtLimit;
  readonly equipmentSlot = equipmentSlot;
  readonly isMountedClass = isMountedClass;
  readonly isAttackMagic = isAttackMagic;
  readonly betaView = signal(true);
  /** Matches the 720px mobile breakpoint, where only the collapsed (tabbed) summary is offered, without Expand/Collapse. */
  readonly mobileLayout = inject(MobileLayoutService).mobile;
  /**
   * On mobile the tabbed summary is too tall to pin, so it scrolls away and the timeline's own sticky
   * header and stat columns take over the top of the screen.
   */
  readonly summaryScrolls = computed(() => this.betaView() && this.mobileLayout());
  /** Set once the scrolling mobile summary's tabs have left the top of the screen. */
  readonly summaryTableHidden = signal(false);
  readonly keyboardAdjusting = signal(false);
  private readonly keyboardDropdowns = new Set<EventTarget>();
  private dropdownScroll: { select: EventTarget; scroller: HTMLElement; top: number } | null = null;
  readonly statLabels = STAT_LABELS;
  readonly minLevel = MIN_LEVEL;
  readonly maxLevel = MAX_LEVEL;
  readonly header = viewChild<ElementRef<HTMLElement>>('pageHeader');
  readonly part3Input = viewChild<ElementRef<HTMLInputElement>>('part3Input');
  readonly editingPart3Level = signal(false);
  readonly manageSaves = viewChild<ElementRef<HTMLDetailsElement>>('manageSaves');
  readonly headerHeight = signal(0);
  readonly timelineElement = viewChild<ElementRef<HTMLElement>>('timelineElement');
  readonly timelineTableOnly = signal(false);
  readonly identityOffset = signal(0);
  readonly boosterEditor = signal<{ sectionId: number; entries: BoosterEntry[]; inherited: BoosterCounts } | null>(null);
  readonly boosterEditorError = signal<string | null>(null);

  openBoosters(view: SectionView): void {
    const section = view.section;
    const parent = section.exam && this.seedMap().sections.find((entry) => entry.id === section.exam!.parentId);
    this.boosterEditorError.set(null);
    this.boosterEditor.set({
      sectionId: section.id,
      inherited: parent ? boosterUsage(this.seedMap().sections, parent, section.exam!.afterRowId) : {},
      entries: [
        { key: null, level: this.startLevelOf(view), label: `Lv ${this.startLevelOf(view)} · before this timeline's level ups`, counts: section.boosters?.find((use) => use.rowId === null)?.counts ?? {} },
        ...section.rows.map((row, index) => ({
          key: row.id, level: this.levelOf(view, index), label: `Lv ${this.levelOf(view, index)} · after level up`,
          counts: section.boosters?.find((use) => use.rowId === row.id)?.counts ?? {},
        })),
      ],
    });
  }

  onBoostersConfirmed(entries: BoosterEntry[]): void {
    const editor = this.boosterEditor();
    if (!editor) return;
    const error = this.state.setBoosters(editor.sectionId, entries
      .filter((entry) => Object.values(entry.counts).some((count) => count > 0))
      .map((entry) => ({ rowId: entry.key, counts: entry.counts })));
    this.boosterEditorError.set(error);
    if (!error) this.boosterEditor.set(null);
  }
  readonly helpText = [
    'Enter the unit’s stats and change the starting level if it is not 1. Mark which stats rose on each level up.',
    'Recruited selection fills the starting class, level, stats, skill ranks, abilities, combat arts, and supported equipment from a character’s route and chapter. Unsupported items are omitted. Changing selections starts a new map; unsaved changes require confirmation.',
    'Saves loads a browser save. Manage Saves imports JSON files, deletes saves, or downloads the selected save. New Plan / New Map starts over. Save Plan / Save Map creates a named save or overwrites the active save. The bottom Saves panel also offers Overwrite, Rename, Download, and Delete actions.',
    'In Mapper, Add levels opens a draft for the selected timeline, with one level ready to mark. Choose a count to enter a batch up to Lv 99, then confirm. Cancel leaves the timeline unchanged.',
    'The main actions and Timeline controls stay visible while scrolling. On mobile, open Actions beside the timeline selector for the Timeline utilities. Exam / Reclass applies to the selected timeline; Current follows the latest branch.',
    'Starting stats exclude mount bonuses. Each timeline adds its mount’s bonus at the selected bond level.',
    'Stat boosters adds permanent base stats at the selected mapped level, after its level up, or before the timeline starts. Enter starting stats before these recorded boosters. Each item has a timeline-wide use limit; branches inherit uses before the fork and track the remaining allowance independently.',
    'Use Classes to choose classes the unit already has available; Noble/Commoner is always available. Use Abilities to equip up to five stat-boosting abilities for each section.',
    'Use Inventory to carry up to six items, including multiple weapons, and equip one weapon or attack magic and one each of Shield, Mask, Staff, Outfit, Headpiece, and Accessory. On the expanded sheet, select a carried item to equip or unequip it. Attack magic does not use an inventory slot. Item stat bonuses share the +10 non-class bonus limit with mounts and abilities; they do not change level-up growth.',
    'In Planner, Expand opens the character sheet. On mobile, the character card stays visible and reveals the compact summary as you scroll; scroll back up or use Expand to return to the sheet. Edit Skill Lv ranks from E through S+ to unlock the unit’s eligible equipment, abilities, combat arts, and magic. Ranks and sheet loadout changes apply to the entire mapped character and are saved with the map. Lowering a rank retains selections but disables bonuses from ineligible items and abilities.',
    'Use the Timeline selector to focus a branch, or Current to follow the latest branch. A marked stat may fill automatically when the same roll raised another stat with an equal or lower growth rate, once a level up on that roll raised 3 or more stats.',
    'Press + beside a level to branch off with an exam in place of that level up, or choose Exam / Reclass to continue the seed with an exam row and a new level. Passing an exam raises stats below the new class floor; the added points appear on the exam line and the pass chance is available in Seed RNG.',
    'Choose Reclass in the same dialog to switch to a class the unit already has from that level on. The level stays, and the new class growth rates appear on a reclass row above it.',
  ];
  /** Shown first in the experimental view's help. */
  readonly experimentalHelp = [
    'Planner automatically reconstructs the growth RNG. Each level-up and exam advances the seed once; reclasses do not. Switch to Mapper for manual entry; switching modes starts a new map, while browser saves are retained.',
    'Mark a level’s stats, then add the next level (+ Lv or Exam / Reclass): the search runs in the background with progress at the top of the timeline. Level-ups before Part 3 must show at least two increases, or the search waits. A single match is offered for confirmation; Cancel retains it for the Check Seed button. If none match, correct your entries and add a level to restart the search.',
    'With a seed, every timeline, including new branches, is filled through Lv 99. After confirming the seed, generated level-ups and starting data are read-only and use the same bright completed appearance as known entries. Clear Seed removes generated rows but keeps the found seed until entry data changes; Check Seed can apply it again. Branch creation remains available while a seed is applied. Level-ups raising at most two stats have a red flag as reroll candidates.',
    'Before a seed is confirmed, each level shows ✓ for recorded growth matching the prediction, ! when it differs (the differing stats are outlined), or ◇ for predictions. Seed-populated levels use the completed ✓ appearance but remain read-only. Tap a badge or exam prediction for the rolls, rerolls, fallback picks and seeds.',
    'Set the level Part 3 begins at so level-ups stop requiring two increased stats. These rules match public simulator results but are unverified against the game, so treat predictions as provisional.',
  ];

  readonly allUnits = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  readonly battalions = toSignal(this.api.getBattalions(), { initialValue: [] as Battalion[] });
  readonly battalionGroups = computed(() => BATTALION_TYPE_ORDER.map((type) => ({
    type, battalions: this.battalions().filter((battalion) => battalion.type === type),
  })));
  private readonly classes = toSignal(this.api.getClasses(), {
    initialValue: [] as UnitClass[],
  });

  private readonly startingClass = computed(
    () => this.classes().find((unitClass) => unitClass.name === ALWAYS_AVAILABLE_CLASS) ?? null,
  );

  readonly statBoostAbilities = toSignal(this.api.getStatBoostAbilities(), {
    initialValue: [] as StatBoostAbility[],
  });

  private readonly unitAbilities = computed(() => abilitiesFor(this.statBoostAbilities(), this.unitName() || null));

  private readonly unitName = computed(() => this.api.unitById(this.seedMap().unitId)?.name ?? '');
  readonly summaryUnit = computed(() => this.allUnits().find((unit) => unit.id === this.seedMap().unitId) ?? null);

  readonly maxAbilities = MAX_EQUIPPED_ABILITIES;

  private readonly classAbilities = toSignal(this.api.getClassAbilities(), {
    initialValue: [] as ClassAbility[],
  });

  private readonly abilityClasses = computed(() => {
    const result = new Map<string, UnitClass[]>();

    for (const ability of this.classAbilities()) {
      const teachers = this.classes().filter((unitClass) => unitClass.masterAbilities.includes(ability.id));

      if (teachers.length > 0) {
        result.set(ability.name, teachers);
      }
    }

    return result;
  });

  private missingClassesFor(ability: StatBoostAbility, sectionId: number): UnitClass[] {
    const teachers = this.abilityClasses().get(ability.name);
    const pool = new Set((this.availableBySection().get(sectionId) ?? []).map((unitClass) => unitClass.id));

    return !teachers || teachers.some((unitClass) => pool.has(unitClass.id)) ? [] : teachers;
  }

  readonly units = computed(() => this.api.pickableUnits(this.spoilers.filter(this.allUnits())));
  readonly setupSource = signal<SetupSource>('manual');
  readonly recruitmentUnits = computed(() =>
    this.units().filter((unit) => this.recruitmentData.routesWithChapters(unit.name).length > 0),
  );
  readonly recruitmentUnitId = signal<number | null>(null);
  readonly recruitmentUnit = computed(() =>
    this.recruitmentUnits().find((unit) => unit.id === this.recruitmentUnitId()) ?? null,
  );
  readonly recruitmentRoutes = computed(() => {
    const unit = this.recruitmentUnit();
    return unit ? this.recruitmentData.routesWithChapters(unit.name) : [];
  });
  readonly recruitmentRouteKey = signal<string | null>(null);
  readonly recruitmentRoute = computed(() =>
    this.recruitmentRoutes().find((route) => route.key === this.recruitmentRouteKey()) ?? null,
  );
  readonly recruitmentChapterNumber = signal<number | null>(null);
  readonly recruitmentNotice = signal('');
  private recruitmentBaseline: string | null = null;
  private readonly allMounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });

  readonly classGroups = computed<SelectItemGroup[]>(() =>
    this.groupClasses(this.visibleClasses()),
  );

  private readonly usableClasses = computed(() => {
    const unit = this.api.unitById(this.seedMap().unitId);
    return this.api.classesForUnit(unit);
  });
  private readonly visibleClasses = computed(() => {
    const unit = this.api.unitById(this.seedMap().unitId);
    return this.api.fixedClassForUnit(unit) ? this.usableClasses() : this.spoilers.filter(this.usableClasses());
  });

  private readonly mountsByClass = signal<ReadonlyMap<number, Mount[]>>(new Map());
  private readonly requestedClasses = new Set<number>();

  readonly examDialog = signal<ExamDialogState | null>(null);
  readonly rngSectionId = signal<number | null>(null);
  readonly pickerDialog = signal<PickerDialogState | null>(null);

  readonly pickerConfig = computed<PickerConfig | null>(() => {
    const dialog = this.pickerDialog();

    if (!dialog) {
      return null;
    }

    if (dialog.kind === 'classes') {
      const fixedClass = this.api.fixedClassForUnit(this.api.unitById(this.seedMap().unitId));
      const always = new Set([...this.state.alwaysAvailableClassIds, ...(fixedClass ? [fixedClass.id] : [])]);

      return {
        title: 'Available classes',
        context: `Classes the unit can take without an exam. ${ALWAYS_AVAILABLE_CLASS} is always available.`,
        groups: this.groupClasses(this.visibleClasses()).map((group) => ({
          label: group.label,
          items: group.items.map((unitClass) => ({
            id: String(unitClass.id),
            name: unitClass.name,
            fixed: always.has(unitClass.id),
          })),
        })),
        selected: this.seedMap().availableClassIds.map(String),
        max: null,
      };
    }

    const view = this.sectionViews().find((candidate) => candidate.section.id === dialog.sectionId);
    const level = view ? this.endLevelOf(view) : 0;
    const abilities = this.unitAbilities().filter((ability) => this.missingClassesFor(ability, dialog.sectionId).length === 0);

    return {
      title: `Stat abilities${view ? ` · ${view.title}` : ''}`,
      context: `Up to ${MAX_EQUIPPED_ABILITIES} can be equipped. A class's mastery ability needs that class in the available classes. Picking an upgrade replaces the ability it upgrades.`,
      groups: statAbilityPickerGroups(abilities, level),
      selected: view ? this.equippedAbilities(view).map(familyOf) : [],
      max: MAX_EQUIPPED_ABILITIES,
      weaponNeeded: usesWeapon(this.unitName(), level, []),
    };
  });

  readonly rngSections = computed<RngSection[]>(() =>
    this.sectionViews().map((view) => ({
      id: view.section.id,
      title: view.title,
      rows: [
        ...(view.exam
          ? [
              {
                label: this.examLabel(view),
                exam: true,
                passChance: view.section.exam?.passed ? view.section.exam.chance : null,
                ...this.rngExamRolls(view.exam.slot, view.section.exam?.chance ?? 0, !view.section.exam?.reclass),
              },
            ]
          : []),
        ...view.section.rows.flatMap((row, index) => [
          ...(row.exam
            ? [
                {
                  label: row.exam.passed ? 'Exam' : 'Skip',
                  exam: true,
                  passChance: row.exam.passed ? row.exam.chance : null,
                  ...this.rngExamRolls(this.slotOf(view, index) - 1, row.exam.chance, true),
                },
              ]
            : []),
          ...this.rngLevelRows(view, index),
        ]),
      ],
    })),
  );

  private rngLevelRows(view: SectionView, index: number): RngRow[] {
    const label = `Lv ${this.levelOf(view, index)}`;
    const prediction = this.experimental ? this.deterministic.rowPrediction(view, index) : null;
    if (!prediction) {
      return [{ label, exam: false, passChance: null, rolls: this.rollsAt(this.slotOf(view, index)) }];
    }
    return prediction.result.attempts.map((attempt, attemptIndex, attempts) => ({
      label: attempts.length > 1 ? `${label} (${attemptIndex + 1}/${attempts.length})` : label,
      exam: false,
      passChance: null,
      predicted: true,
      ...(attempts.length > 1 ? { attempt: attempt.accepted ? 'accepted' as const : 'discarded' as const } : {}),
      rolls: this.statKeys.map((stat): RollEstimate => {
        const roll = attempt.rolls[stat];
        return roll === undefined
          ? { state: 'none', text: '—' }
          : { state: attempt.gains[stat] > 0 ? 'below' : 'above', text: `${Math.floor(rollPercent(roll))}%` };
      }),
    }));
  }

  private rngExamRolls(slot: number, chance: number, isExam: boolean): Pick<RngRow, 'rolls' | 'predicted'> {
    const seed = this.experimental && isExam ? this.deterministic.seedAt(slot) : null;
    if (seed === null) return { rolls: this.rollsAt(slot) };
    const result = simulateExam(seed, chance);
    return {
      predicted: true,
      rolls: this.statKeys.map((stat): RollEstimate => stat === 'str'
        ? { state: result.passed ? 'below' : 'above', text: `${Math.floor(rollPercent(result.roll))}%` }
        : { state: 'none', text: '—' }),
    };
  }

  openRng(): void {
    const seed = this.sectionViews()[0];

    if (seed && this.canOpenRng()) {
      this.rngSectionId.set(seed.section.id);
    }
  }

  closeRng(): void {
    this.rngSectionId.set(null);
  }

  fixMismatchedLevels(): void {
    this.rngFixError.set(null);
    if (!this.experimental || this.deterministic.settings().seed === null) {
      this.rngFixError.set('A known seed is required to fix level-ups.');
      return;
    }

    const limit = this.sectionViews().reduce((count, view) => count + view.section.rows.length, 0);
    let repaired = 0;
    for (; repaired <= limit; repaired++) {
      let first: { view: SectionView; index: number; slot: number } | null = null;
      for (const view of this.sectionViews()) {
        for (let index = 0; index < view.section.rows.length; index++) {
          const prediction = this.deterministic.rowPrediction(view, index);
          if (prediction?.conflicts.length && (!first || prediction.slot < first.slot)) {
            first = { view, index, slot: prediction.slot };
          }
        }
      }
      if (!first) {
        this.rngDetails.set(null);
        return;
      }
      if (repaired === limit) break;
      const { view, rowIndex } = this.rowOwner(first.view, first.index);
      const prediction = this.deterministic.rowPrediction(view, rowIndex);
      const growth = this.rowGrowth(view, rowIndex);
      const row = view.section.rows[rowIndex];
      if (!prediction || !growth || !row || row.predicted) break;
      this.state.applyPredictedRows([{
        sectionId: view.section.id,
        marks: [{ rowId: row.id, marks: predictedMarks(prediction.result, growth) }],
        append: [], remove: [], clear: [],
      }]);
      this.state.applyPredictedRows(this.deterministic.predictedRowPlans());
    }
    this.rngFixError.set('Some mismatches could not be fixed. Review the timelines and try again.');
  }

  updateDeterministicSettings(change: Partial<DeterministicSettings>): void {
    this.state.setDeterministicSettings({ ...this.deterministic.settings(), ...change });
  }

  onPart3LevelChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const text = input.value.trim();
    const level = text === '' ? null : Number(text);
    if (level === null || (Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL)) {
      this.updateDeterministicSettings({ part3Level: level });
    } else {
      input.value = String(this.deterministic.settings().part3Level ?? '');
    }
  }

  readonly seedFinderStatus = computed(() => {
    const finder = this.seedFinder;
    if (!this.experimental || this.deterministic.settings().seed !== null) return null;
    switch (finder.status()) {
      case 'invalid': return finder.problem();
      case 'ambiguous': return 'Several seeds still match. Add another level to narrow them down.';
      case 'none': return 'No candidates found. Retry with known good level-ups or correct your entries.';
      case 'stale': return finder.problem() ?? 'An earlier level changed. The seed search restarts when you add a level.';
      default: return this.seedMap().seedFound === 'ERROR'
        ? 'No candidates found. Retry with known good level-ups or correct your entries.' : null;
    }
  });

  /** Experimental view: predicts an exam taken at `slot` from the seed, when it is known. */
  examPredictor(slot: number): ((chance: number) => DeterministicExamResult) | null {
    const seed = this.experimental ? this.deterministic.seedAt(slot) : null;
    return seed === null ? null : (chance) => simulateExam(seed, chance);
  }

  /** Experimental view: hands a newly added level to the automatic seed finder. */
  private pushLevels(sectionId: number, pendingRowId: number | null): void {
    if (!this.experimental) return;
    const view = this.sectionViews().find((candidate) => candidate.section.id === sectionId);
    if (view) {
      this.seedFinder.push(view, pendingRowId);
      if (this.seedFinder.status() !== 'idle') this.seedCleared.set(false);
    }
  }

  checkSavedSeed(): void {
    if (this.needsSeedCheck()) this.seedFinder.showCandidate();
  }

  confirmFoundSeed(): void {
    const saved = this.loadedSave();
    const unchanged = this.changeCount() === 0;
    if (this.seedFinder.confirmCandidate() && unchanged && saved && this.checkedSave?.id === saved.id) {
      const plans = this.deterministic.predictedRowPlans();
      if (plans.length) this.state.applyPredictedRows(plans);
      this.persistAutomaticMap(saved);
    }
  }

  openSeedRetry(): void {
    this.seedFinder.dismissNotice();
    this.seedRetryError.set(null);
    this.retryingSeed.set(true);
  }

  retrySeed(keys: string[]): void {
    const error = this.seedFinder.retry(keys);
    this.seedRetryError.set(error);
    if (!error) {
      this.retryingSeed.set(false);
      this.seedCleared.set(false);
    }
  }

  setSeedSearchCandidate(seedFound: string, slot: number): void {
    this.state.setSeedSearchCandidate(seedFound, { ...this.deterministic.settings(), seed: null, slot, source: 'search' });
  }

  setSeedSearchState(seedFound: string, seedPopulated: boolean): void {
    this.state.setSeedSearchState(seedFound, seedPopulated);
  }

  setSeedSearchSelection(levels: readonly SeedSearchLevelRef[], selected: readonly SeedSearchLevelRef[]): void {
    this.state.setSeedSearchSelection(levels, selected);
  }

  addSeedSearchLevels(levels: readonly SeedSearchLevelRef[]): void {
    this.state.addSeedSearchLevels(levels);
  }

  clearSeedSearchSelection(): void {
    this.state.clearSeedSearchSelection();
  }

  clearSeedSearchState(): void {
    if (this.deterministic.settings().seed !== null) this.updateDeterministicSettings({ seed: null });
    this.state.setSeedSearchState('', false);
  }

  clearFoundSeed(): void {
    if (!this.seedLocked()) return;
    const seedFound = this.seedMap().seedFound;
    this.seedFinder.reset();
    this.retryingSeed.set(false);
    this.seedRetryError.set(null);
    this.clearSeedSearchState();
    this.state.setSeedSearchState(seedFound, false);
    this.seedCleared.set(false);
  }

  private invalidateUnappliedSeed(): void {
    if (!this.experimental || this.seedLocked() || parseSeed(this.seedMap().seedFound) === null) return;
    this.seedFinder.reset();
    this.clearSeedSearchState();
    this.clearSeedSearchSelection();
    this.seedCleared.set(true);
  }

  /** Persist only RNG metadata, never unrelated unsaved map edits. */
  persistCheckedSeed(): void {
    const checked = this.checkedSave;
    const saved = checked ? this.storage.get(checked.id) : null;
    if (!checked || !saved) return;
    if (this.seedCheckData(this.serializer.toDto(this.serializer.fromDto(saved.seed))) !== checked.data) {
      this.checkedSave = null;
      return;
    }
    const current = this.currentDto();
    if (this.seedCheckData(current) !== checked.data) return;
    const map = this.seedMap();
    this.storage.overwrite(saved.id, {
      ...saved.seed, rng: { ...this.deterministic.settings() },
      seedFound: map.seedFound, seedPopulated: map.seedPopulated,
      sections: saved.seed.sections.map((section, index) => {
        const { seedSearchSelectedRows: _, seedSearchIgnoredRows: __, seedSearchIgnoredExams: ___,
          seedSearchIgnoredBranchExam: ____, ...rest } = section;
        const selection = current.sections[index];
        return {
          ...rest,
          ...(selection.seedSearchSelectedRows?.length ? { seedSearchSelectedRows: [...selection.seedSearchSelectedRows] } : {}),
          ...(selection.seedSearchIgnoredRows?.length ? { seedSearchIgnoredRows: [...selection.seedSearchIgnoredRows] } : {}),
          ...(selection.seedSearchIgnoredExams?.length ? { seedSearchIgnoredExams: [...selection.seedSearchIgnoredExams] } : {}),
          ...(selection.seedSearchIgnoredBranchExam ? { seedSearchIgnoredBranchExam: true as const } : {}),
        };
      }),
    });
  }

  private persistAutomaticMap(save: { id: string; name: string }): void {
    const stored = this.storage.get(save.id);
    if (!stored || this.checkedSave?.id !== save.id || this.serializer.missingNames(stored.seed).length
      || this.seedCheckData(this.serializer.toDto(this.serializer.fromDto(stored.seed))) !== this.checkedSave.data) return;
    const dto = this.currentDto();
    if (this.storage.overwrite(save.id, dto)) {
      this.checkedSave = { id: save.id, data: this.seedCheckData(dto) };
      this.state.markSaved(save);
    }
  }

  discardCheckedSeed(): void {
    this.checkedSave = null;
  }

  private seedCheckData(dto: ReturnType<SeedSerializerService['toDto']>): string {
    const { rng, sections, seedFound: _, seedPopulated: __, ...data } = dto;
    const { part3Level, minimumBeforePart3, minimumFromPart3 } = rng ?? DEFAULT_SETTINGS;
    return JSON.stringify({ ...data, rng: { part3Level, minimumBeforePart3, minimumFromPart3 }, sections: sections.map((section) => {
      const { seedSearchSelectedRows: _, seedSearchIgnoredRows: __, seedSearchIgnoredExams: ___, seedSearchIgnoredBranchExam: ____, ...rest } = section;
      return rest;
    }) });
  }

  requestMode(planner: boolean): void {
    if (planner === this.betaView()) return;
    this.guard({
      kind: 'mode', planner,
      message: `Switching to ${planner ? 'Planner' : 'Mapper'} starts a new growth map. Saved maps remain in Saves.`,
    }, () => {
      this.reset();
      this.betaView.set(planner);
    });
  }

  private lastRowId(sectionId: number): number | null {
    return this.seedMap().sections.find((section) => section.id === sectionId)?.rows.at(-1)?.id ?? null;
  }

  /** Experimental view: whether the last level is a prediction that would be filled again if removed. */
  keepsPredictedLevels(view: SectionView): boolean {
    return this.experimental && this.deterministic.settings().seed !== null && view.section.rows.at(-1)?.predicted === true;
  }

  constructor() {
    afterRenderEffect((onCleanup) => {
      if (this.animatedLevelKey() === null) return;
      const stop = () => this.animatedLevelKey.set(null);
      document.addEventListener('scroll', stop, { capture: true, passive: true });
      onCleanup(() => document.removeEventListener('scroll', stop, true));
    });
    afterRenderEffect(() => {
      if (this.editingPart3Level()) this.part3Input()?.nativeElement.focus();
    });
    effect(() => {
      if (this.experimental) {
        const plans = this.deterministic.predictedRowPlans();
        if (plans.length) untracked(() => {
          this.seedFinder.check();
          const saved = this.loadedSave();
          const unchanged = this.changeCount() === 0;
          this.state.applyPredictedRows(plans);
          if (unchanged && saved) this.persistAutomaticMap(saved);
        });
      }
    });
    effect(() => {
      if (this.experimental) this.seedFinder.check();
    });
    this.destroyRef.onDestroy(() => this.seedFinder.dispose());
    effect(() => {
      if (this.mobileLayout() && this.sheetExpanded()) this.sheetExpanded.set(false);
    });
    afterRenderEffect(() => {
      this.classGridClose()?.nativeElement.focus();
    });
    afterRenderEffect((onCleanup) => {
      const header = this.header()?.nativeElement;
      if (!header) {
        this.headerHeight.set(0);
        return;
      }
      const observer = new ResizeObserver(() => this.headerHeight.set(header.getBoundingClientRect().height));
      observer.observe(header);
      this.headerHeight.set(header.getBoundingClientRect().height);
      onCleanup(() => observer.disconnect());
    });
    afterRenderEffect((onCleanup) => {
      this.focusedTimeline();
      const tabs = this.summaryScrolls() && !this.sheetExpanded()
        ? this.header()?.nativeElement.querySelector<HTMLElement>('.summary-tab-stack')
        : null;
      if (!tabs || typeof IntersectionObserver === 'undefined') {
        this.summaryTableHidden.set(false);
        return;
      }
      const observer = new IntersectionObserver(([entry]) => {
        const top = entry.rootBounds?.top ?? 0;
        this.summaryTableHidden.set(!entry.isIntersecting && entry.boundingClientRect.bottom <= top);
      }, { root: tabs.closest('main') });
      observer.observe(tabs);
      onCleanup(() => observer.disconnect());
    });
    afterRenderEffect((onCleanup) => {
      const timeline = this.timelineElement()?.nativeElement;
      const summary = this.header()?.nativeElement.querySelector<HTMLElement>('.mapper-summary');
      const identity = summary?.querySelector<HTMLElement>('.summary-identity-column');
      const seeds = timeline?.closest<HTMLElement>('.seeds');
      const main = timeline?.closest<HTMLElement>('main');
      if (!this.betaView() || this.sheetExpanded() || this.summaryScrolls() || !timeline || !summary || !identity || !seeds || !main) {
        this.timelineTableOnly.set(false);
        this.identityOffset.set(0);
        return;
      }

      const stacked = matchMedia('(max-width: 900px)');
      let frame = 0;
      const update = () => {
        frame = 0;
        const scroller = getComputedStyle(seeds).overflowY === 'visible' ? main : seeds;
        const gap = parseFloat(getComputedStyle(summary).rowGap) || 0;
        const distance = identity.getBoundingClientRect().height + gap;
        const overlap = scroller.getBoundingClientRect().top + summary.getBoundingClientRect().height - timeline.getBoundingClientRect().top;
        const progress = stacked.matches && distance > 0 ? Math.min(1, Math.max(0, overlap / distance)) : 0;
        this.timelineTableOnly.set(progress === 1);
        this.identityOffset.set(distance * progress);
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(update);
      };
      const observer = new ResizeObserver(schedule);
      [timeline, summary, identity, seeds, main].forEach((element) => observer.observe(element));
      main.addEventListener('scroll', schedule, { passive: true });
      seeds.addEventListener('scroll', schedule, { passive: true });
      stacked.addEventListener('change', schedule);
      window.addEventListener('resize', schedule);
      schedule();
      onCleanup(() => {
        observer.disconnect();
        main.removeEventListener('scroll', schedule);
        seeds.removeEventListener('scroll', schedule);
        stacked.removeEventListener('change', schedule);
        window.removeEventListener('resize', schedule);
        if (frame) cancelAnimationFrame(frame);
      });
    });
    effect(() => {
      for (const section of this.seedMap().sections) {
        this.loadMounts(effectiveClassId(this.seedMap().sections, section));

        for (const row of section.rows) {
          this.loadMounts(rowSwitchesTo(row));
        }

        for (const comparator of section.comparators) {
          this.loadMounts(comparator.classId);
        }
      }
    });

    effect((onCleanup) => {
      if (this.status() === null) return;
      const timer = this.zone.runOutsideAngular(() => setTimeout(() => this.status.set(null), STATUS_DISMISS_MS));
      onCleanup(() => clearTimeout(timer));
    });

    const dropped = this.storage.droppedOnLoad;

    if (dropped > 0) {
      this.status.set(
        `Deleted ${dropped} old ${dropped === 1 ? 'save' : 'saves'} that used the multi-seed format and can no longer be loaded.`,
      );
    }
  }

  // --- sections ----------------------------------------------------------

  readonly sectionViews = computed<SectionView[]>(() => {
    const map = this.seedMap();
    const views: SectionView[] = [];
    const byId = new Map<number, SectionView>();
    let examNumber = 0;
    let reclassNumber = 0;

    for (const section of map.sections) {
      const classId = this.api.fixedClassForUnit(this.api.unitById(map.unitId))?.id ?? effectiveClassId(map.sections, section);
      const mount = this.resolveMount(classId, section.mountId);
      const mountLevel = bondLevelOf(mount, section.mountLevel)?.level ?? null;
      let view: SectionView;

      if (section.exam) {
        const parent = byId.get(section.exam.parentId);

        if (!parent) {
          continue;
        }

        const from = this.positionAfter(parent, section.exam.afterRowId);
        const reclass = section.exam.reclass === true;

        view = {
          section,
          title: reclass ? `Reclass ${++reclassNumber}` : `Exam ${++examNumber}`,
          classId,
          mount,
          mountLevel,
          growth: this.combine(map.unitId, classId, mount, mountLevel, from.level + 1),
          parentTitle: parent.title,
          exam: reclass ? null : { slot: from.slot + 1, level: from.level },
          reclass,
          firstSlot: from.slot + (reclass ? 1 : 2),
          firstLevel: from.level + 1,
        };
      } else {
        view = {
          section,
          title: 'Seed',
          classId,
          mount,
          mountLevel,
          growth: this.combine(map.unitId, classId, mount, mountLevel, map.statsLevel + 1),
          parentTitle: null,
          exam: null,
          reclass: false,
          firstSlot: 0,
          firstLevel: map.statsLevel + 1,
        };
      }

      views.push(view);
      byId.set(section.id, view);
    }

    return views;
  });

  private readonly rowClasses = computed(() => {
    const result = new Map<number, {
      classId: number | null;
      mount: Mount | null;
      mountLevel: number | null;
      growth: GrowthRates;
    }[]>();

    for (const view of this.sectionViews()) {
      let classId = view.classId;
      let selection = { mountId: view.section.mountId, mountLevel: view.section.mountLevel };

      result.set(
        view.section.id,
        view.section.rows.map((row, rowIndex) => {
          classId = this.api.fixedClassForUnit(this.api.unitById(this.seedMap().unitId))?.id ?? rowSwitchesTo(row) ?? classId;
          selection = row.mount ?? selection;
          const mount = this.resolveMount(classId, selection.mountId);
          const mountLevel = bondLevelOf(mount, selection.mountLevel)?.level ?? null;
          return {
            classId, mount, mountLevel,
            growth: this.combine(this.seedMap().unitId, classId, mount, mountLevel, this.levelOf(view, rowIndex)),
          };
        }),
      );
    }

    return result;
  });

  slotOf(view: SectionView, rowIndex: number): number {
    return levelSlot(view.firstSlot, view.section.rows, rowIndex);
  }

  rowClassId(view: SectionView, rowIndex: number): number | null {
    if (view.previewExamRowIndex !== undefined && rowIndex === view.section.rows.length - 1) {
      rowIndex = view.previewExamRowIndex;
    }
    return this.rowClasses().get(view.section.id)?.[rowIndex]?.classId ?? view.classId;
  }

  rowGrowth(view: SectionView, rowIndex: number): GrowthRates | null {
    return view.classId === null
      ? null
      : (this.rowClasses().get(view.section.id)?.[rowIndex]?.growth ?? view.growth);
  }

  rowGrowthDetails(view: SectionView, rowIndex: number, nextLevel = false, displayedGrowth?: GrowthRates | null): Record<StatKey, { boosted: boolean; title: string; breakdown: CompactBreakdown }> {
    const selected = this.allUnits().find((unit) => unit.id === this.seedMap().unitId);
    const base = this.allUnits().find((unit) => unit.name === characterKey(selected?.name ?? '')) ?? selected;
    const unitClass = this.classes().find((unitClass) => unitClass.id === this.rowClassId(view, rowIndex));
    const config = unitClass && CLASS_LEVEL_CONFIGS[unitClass.name];
    const level = this.levelOf(view, rowIndex) + (nextLevel ? 1 : 0);
    const levelBonus = toGrowth(config ? config.bonuses[classLevelGate(config, level)] : null);
    const growth = displayedGrowth === undefined ? (nextLevel ? this.endGrowth(view) : this.rowGrowth(view, rowIndex)) : displayedGrowth;
    const mount = this.rowMount(view, rowIndex);
    const mountGrowth = mountGrowthAt(mount.mount, mount.level);
    return Object.fromEntries(this.statKeys.map((stat) => {
      const classValue = (unitClass?.[stat] ?? 0) + levelBonus[stat];
      const assigned = mountGrowth[stat] * (config?.mountMultiplier ?? 1);
      const baseValue = base?.[stat] ?? 0;
      const modifier = (growth?.[stat] ?? 0) - baseValue - classValue - assigned;
      return [stat, {
        boosted: hasStatBonus(assigned + modifier),
        title: growthBreakdown(baseValue, classValue, assigned, modifier),
        breakdown: compactBreakdown(baseValue, classValue, assigned, modifier, '%'),
      }];
    })) as Record<StatKey, { boosted: boolean; title: string; breakdown: CompactBreakdown }>;
  }

  rowMount(view: SectionView, rowIndex: number): { mount: Mount | null; level: number | null } {
    if (rowIndex === view.section.rows.length - 1) {
      rowIndex = view.previewExamRowIndex ?? view.previewMountRowIndex ?? rowIndex;
    }
    const row = this.rowClasses().get(view.section.id)?.[rowIndex];
    return row ? { mount: row.mount, level: row.mountLevel } : { mount: view.mount, level: view.mountLevel };
  }

  endGrowth(view: SectionView): GrowthRates | null {
    const index = view.section.rows.length - 1;
    const classId = this.rowClassId(view, index);
    if (classId === null || this.seedMap().unitId === null || this.endLevelOf(view) >= MAX_LEVEL) return null;
    const { mount, level } = this.rowMount(view, index);
    return this.combine(this.seedMap().unitId, classId, mount, level, this.endLevelOf(view) + 1);
  }

  summaryGrowth(view: SectionView): GrowthRates | null {
    const index = view.section.rows.length - 1;
    const classId = this.rowClassId(view, index);
    if (classId === null || this.seedMap().unitId === null) return null;
    const { mount, level } = this.rowMount(view, index);
    return this.combine(this.seedMap().unitId, classId, mount, level, this.endLevelOf(view));
  }

  /** Growth rates for a future level of this timeline, continuing its last class and mount. */
  forecastGrowth(view: SectionView, level: number): GrowthRates | null {
    const index = view.section.rows.length - 1;
    const classId = this.rowClassId(view, index);
    if (classId === null || this.seedMap().unitId === null || level > MAX_LEVEL) return null;
    const { mount, level: bondLevel } = this.rowMount(view, index);
    return this.combine(this.seedMap().unitId, classId, mount, bondLevel, level);
  }

  equipmentNames(view: SectionView): readonly string[] {
    return this.seedMap().loadout?.equipment ?? view.section.equipment ?? [];
  }

  inventoryNames(section: SeedSection): readonly string[] {
    return this.seedMap().loadout?.inventory ?? (this.seedMap().loadout?.equipment ?? section.equipment ?? [])
      .filter((name) => {
        const item = ITEMS.find((candidate) => candidate.Name === name);
        return item && !isAttackMagic(item);
      });
  }

  abilityNames(view: SectionView): readonly string[] {
    const names = this.seedMap().loadout?.abilities ?? view.section.abilities;
    const ranked = this.seedMap().skillRanks ? upgradeSkillAbilities(this.unitName(), names, this.skillRanks()) : names;
    return upgradePersonalAbilities(this.unitName(), ranked, this.endLevelOf(view));
  }

  spellNames(): readonly string[] {
    return this.seedMap().loadout?.spells ?? [];
  }

  inventoryPickerNames(section: SeedSection): string[] {
    return [...this.inventoryNames(section), ...this.spellNames()];
  }

  currentClass(view: SectionView): UnitClass | null {
    return this.classes().find((candidate) => candidate.id === this.rowClassId(view, view.section.rows.length - 1)) ?? null;
  }

  activeEquipment(view: SectionView): Item[] {
    const items = equippedItems(this.equipmentNames(view));
    return this.seedMap().loadout || this.seedMap().skillRanks
      ? items.filter((item) => this.equipmentLock(item, this.currentClass(view), this.endLevelOf(view)) === null) : items;
  }

  sheetEquipment(view: SectionView): Item[] {
    return this.inventoryNames(view.section).flatMap((name) => {
      const item = ITEMS.find((candidate) => candidate.Name === name);
      return item ? [item] : [];
    });
  }

  sheetInventorySlots(view: SectionView): number[] {
    return Array.from({ length: Math.max(0, MAX_INVENTORY_ITEMS - this.sheetEquipment(view).filter((item) => !isAttackMagic(item)).length) },
      (_, index) => index);
  }

  sheetSkillRanks(view: SectionView) {
    const unit = this.summaryUnit();
    const unitClass = this.currentClass(view);
    return SKILL_KEYS.map((key) => ({ key, label: SKILL_LABELS[key], value: this.skillRanks()[key] ?? 'E',
      preference: unit?.skillPreference[key], usable: !!unitClass?.skills[key] }));
  }

  readonly itemLock = (item: Item): string | null => {
    const view = this.focusedTimeline();
    return view ? this.equipmentLock(item, this.currentClass(view), this.endLevelOf(view)) : 'Select a timeline first.';
  };

  readonly skillRanks = computed<SkillRanks>(() => this.seedMap().skillRanks ?? {});

  onSkillRankChange(change: { skill: SkillKey; rank: SkillRank }): void {
    this.state.setSkillRank(change.skill, change.rank);
  }

  private skillAbilityAvailable(name: string, level: number): boolean {
    return skillEntryAvailable(this.unitName(), name, level, this.skillRanks());
  }

  private equipmentLock(item: Item, unitClass: UnitClass | null, level: number): string | null {
    if (!canEquipItem(item, unitClass)) return 'The current class cannot use this weapon.';
    const ranks = this.skillRanks();
    const requirement = itemRankRequirement(item, ranks);
    if (requirement) return requirement;
    if (['Black Magic', 'White Magic'].includes(item.WeaponType) && !this.spellNames().includes(item.Name) &&
      !learnedMagic(this.unitName(), level, unitClass, ranks)
        .some((spell) => spell.name === item.Name && spell.attack && spell.usable)) {
      return 'This unit has not learned this attack magic at its current skill rank and level.';
    }
    return null;
  }

  summaryEquipment(view: SectionView): { name: string; slot: string; shortSlot: string; bonus: string }[] {
    return equippedItems(this.equipmentNames(view)).map((item) => {
      const slot = equipmentSlot(item);
      return { name: item.Name, slot, shortSlot: SHORT_SLOT_LABELS[slot], bonus: itemBonusDescription(item) };
    });
  }

  summaryTotals(view: SectionView): SummaryTotal[] {
    return this.endStatsOf(view).map((total) => ({
      value: total.value,
      title: this.statTotalTitle(total),
      boosted: this.statHasBonus(total),
      breakdown: total.baseValue === null ? null : compactBreakdown(total.baseValue, total.shownClassBonus, total.assignedBonus, total.modifierBonus, '',
        total.baseValue + total.shownClassBonus + total.assignedBonus + total.modifierBonus < 0),
      base: total.baseValue,
      classBonus: total.appliedClassBonus,
      nonClassBonus: total.appliedNonClassBonus,
    }));
  }

  private summaryBonus(boosts: Partial<Record<AbilityBonusStatKey, number>>): string {
    const keys: AbilityBonusStatKey[] = [...this.statKeys, 'mov', 'bld'];
    const labels: Record<AbilityBonusStatKey, string> = { ...this.statLabels, mov: 'Mov', bld: 'Bld' };
    return keys.filter((stat) => (boosts[stat] ?? 0) !== 0)
      .map((stat) => `${labels[stat]} ${(boosts[stat] ?? 0) > 0 ? '+' : ''}${boosts[stat]}`).join(', ');
  }

  private summaryAbilityBoosts(view: SectionView, ability: StatBoostAbility): Partial<Record<AbilityBonusStatKey, number>> {
    const current = abilityAt(ability, this.endLevelOf(view));
    if (!current) return {};
    const weapon = equipmentWeapon(this.activeEquipment(view).map((item) => item.Name));
    const regular = abilityBoosts([current], weapon);
    return {
      ...current.boosts,
      ...regular,
      ...(weapon ? current.weaponBoosts?.[weapon] ?? {} : {}),
    };
  }

  private summaryMovementBonus(view: SectionView, stat: 'mov' | 'bld'): number {
    const equipped = this.equippedAbilities(view).reduce(
      (sum, ability) => sum + (this.summaryAbilityBoosts(view, ability)[stat] ?? 0), 0,
    );
    const personal = personalBonusesAt(this.unitName(), this.endLevelOf(view)).reduce(
      (sum, ability) => sum + (ability.boosts[stat] ?? 0), 0,
    );
    return equipped + personal;
  }

  summaryAbilities(view: SectionView): { name: string; detail: string; inactive: boolean; passive: boolean }[] {
    const level = this.endLevelOf(view);
    const weapon = equipmentWeapon(this.activeEquipment(view).map((item) => item.Name));
    const equipped = this.abilityNames(view).flatMap((name) => {
      const selected = this.unitAbilities().find((ability) => ability.name === name);
      if (!selected) return [{ name, detail: 'Unavailable', inactive: true, passive: false }];
      const current = abilityAt(selected, level);
      const missing = this.missingClassesFor(selected, view.section.id);
      if (missing.length) return [{ name, detail: 'Requires an available class', inactive: true, passive: false }];
      if (!current) return [{ name, detail: `Available at Lv ${selected.learnedAt}`, inactive: true, passive: false }];
      const detail = this.summaryBonus(this.summaryAbilityBoosts(view, current));
      return [{ name: current.name, detail: detail || 'No bonus with equipped weapon', inactive: !detail, passive: false }];
    });
    const personal = personalBonusesAt(this.unitName(), level).map((bonus) => {
      const detail = this.summaryBonus({ ...bonus.boosts, ...abilityBoosts([bonus], weapon) });
      return { name: bonus.name, detail: detail || 'No bonus with equipped weapon', inactive: !detail, passive: true };
    });
    const blaze = this.summaryBonus(blazeBonusOf(this.unitName()));
    return [...equipped, ...personal, ...(blaze ? [{ name: 'Blaze', detail: blaze, inactive: false, passive: true }] : [])];
  }

  private sheetCombatAbilities(view: SectionView, unitClass: UnitClass | null): ReturnType<typeof battleAbilityDescriptions> {
    return battleAbilityDescriptions([
      ...this.abilityNames(view).filter((name) => this.skillAbilityAvailable(name, this.endLevelOf(view))),
      ...classAbilitiesFor(unitClass).map((ability) => ability.name),
    ]);
  }

  summaryProfile(view: SectionView): SummaryProfile {
    const lastIndex = view.section.rows.length - 1;
    const unit = this.summaryUnit();
    const unitClass = this.classes().find((candidate) => candidate.id === this.rowClassId(view, lastIndex)) ?? null;
    const className = unitClass ? classLabel(unitClass.name, unit) : null;
    const icons = className ? classIcons(className) : [];
    const totals = this.endStatsOf(view);
    const hp = totals[0];
    const strength = totals[STR_INDEX].value;
    const { mount, level } = this.rowMount(view, lastIndex);
    const mountEquipped = isEquippedMount(mount);
    const battalion = this.battalionOf(view);
    const battalionStatus = this.summaryBattalionStatus(view);
    const movAbility = this.summaryMovementBonus(view, 'mov');
    const bldAbility = this.summaryMovementBonus(view, 'bld');
    const movBooster = boosterUsage(this.seedMap().sections, view.section).mov ?? 0;
    const bld = strength === null ? null : battleCombatStats(toGrowth({ str: strength }),
      this.activeEquipment(view).map((item) => item.Name), this.sheetCombatAbilities(view, unitClass),
      unitClass, buildFromStrength(strength) + bldAbility).build;
    const strengthDetail = totals[STR_INDEX];

    return {
      className: className ?? 'No class',
      classIcon: (icons.find((icon) => icon.label === unit?.gender) ?? icons[0])?.src ?? null,
      portrait: unit ? portraitUrl(unit.name) : null,
      unitName: unit?.name ?? null,
      mov: unitClass ? BASE_MOVE + unitClass.bonusStats.mov + movBooster + movAbility : null,
      movTitle: `${statBreakdown(unitClass ? BASE_MOVE : '—', unitClass?.bonusStats.mov ?? 0, 0, movBooster + movAbility)}; ${movBooster} from stat boosters; ${movAbility} from abilities`,
      movBoosted: !!unitClass && hasStatBonus(movBooster + movAbility),
      bld,
      bldBoosted: bld !== null && strengthDetail.baseValue !== null
        && hasStatBonus(bld - buildFromStrength(strengthDetail.baseValue + (strengthDetail.appliedClassBonus ?? 0))),
      identityDetails: {
        hp: { description: SHEET_BASIC_DESCRIPTIONS.hp,
          breakdown: hp.baseValue === null ? undefined : compactBreakdown(hp.baseValue, hp.shownClassBonus, hp.assignedBonus, hp.modifierBonus, '',
            hp.baseValue + hp.shownClassBonus + hp.assignedBonus + hp.modifierBonus < 0) },
        mov: { description: SHEET_IDENTITY_DESCRIPTIONS.mov,
          breakdown: unitClass ? compactBreakdown(BASE_MOVE, unitClass.bonusStats.mov, 0, movBooster + movAbility) : undefined },
        bld: { description: SHEET_IDENTITY_DESCRIPTIONS.bld,
          breakdown: strengthDetail.baseValue === null || strength === null || bld === null ? undefined
            : buildBreakdown(strengthDetail.baseValue, strengthDetail.shownClassBonus,
              strengthDetail.assignedBonus, strengthDetail.modifierBonus, bld - buildFromStrength(strength)) },
      },
      companion: unitClass && isMountedClass(unitClass.name)
        ? {
            label: 'Mount',
            value: mount && mountEquipped ? `${mount.name}${level === null ? '' : ` · Bond ${level}`}` : 'None',
            inactive: !mountEquipped,
            title: mountEquipped ? '' : 'No mount equipped',
            icon: mountIconUrl(this.api.mountTypeOfClass(unitClass.name), mountEquipped),
          }
        : {
            label: 'Battalion',
            value: battalion ? `${battalion.name}${battalionStatus ? ` (${battalionStatus})` : ''}` : 'None',
            inactive: !battalion || battalionStatus !== null,
            title: battalion ? this.battalionHint(view) : '',
            icon: battalion ? battalionIconUrl(battalion.type) : null,
          },
    };
  }

  summaryBattalionStatus(view: SectionView): string | null {
    const classId = this.rowClassId(view, view.section.rows.length - 1);
    const unitClass = this.classes().find((candidate) => candidate.id === classId);
    if (!unitClass) return 'inactive: no class';
    return isMountedClass(unitClass.name) ? 'inactive: mounted' : null;
  }

  private readonly availableBySection = computed(() => {
    const map = this.seedMap();
    const always = this.state.alwaysAvailableClassIds;
    const result = new Map<number, UnitClass[]>();

    for (const section of map.sections) {
      const ids = availableClassIds(map, section, always);
      const fixedClass = this.api.fixedClassForUnit(this.api.unitById(map.unitId));
      result.set(
        section.id,
        this.usableClasses().filter((unitClass) => fixedClass ? unitClass.id === fixedClass.id : ids.has(unitClass.id)),
      );
    }

    return result;
  });

  availableClasses(view: SectionView): UnitClass[] {
    return this.availableBySection().get(view.section.id) ?? [];
  }

  availableClassGroups(view: SectionView): SelectItemGroup[] {
    return this.groupClasses(this.availableClasses(view));
  }

  openClassPicker(): void {
    this.pickerDialog.set({ kind: 'classes' });
  }

  openAbilityPicker(view: SectionView): void {
    if (this.betaView() || this.seedMap().loadout) {
      this.sheetPicker.set('abilities');
      return;
    }
    this.pickerDialog.set({ kind: 'abilities', sectionId: view.section.id });
  }

  hasAvailableAbilities(view: SectionView): boolean {
    return this.unitAbilities().some((ability) =>
      this.missingClassesFor(ability, view.section.id).length === 0 && !abilityLock(ability, this.endLevelOf(view)));
  }

  readonly battalionSectionId = signal<number | null>(null);
  readonly selectedBattalion = computed(() => {
    const section = this.seedMap().sections.find((candidate) => candidate.id === this.battalionSectionId());
    return this.battalions().find((battalion) => battalion.id === section?.battalionId) ?? null;
  });
  onBattalionConfirmed(battalion: Battalion | null): void {
    const sectionId = this.battalionSectionId();
    if (sectionId !== null) this.state.setBattalion(sectionId, battalion?.id ?? null);
    this.battalionSectionId.set(null);
  }

  readonly equipmentSectionId = signal<number | null>(null);
  readonly equipmentSection = computed(() => this.seedMap().sections.find((section) => section.id === this.equipmentSectionId()) ?? null);
  readonly allEquipment = ITEMS;
  readonly inventoryItems = ITEMS.filter((item) =>
    !['Black Magic', 'White Magic'].includes(item.WeaponType) || isUniversalSpell(item));
  readonly manageInventory = computed(() => this.betaView() || this.seedMap().loadout?.inventory !== undefined);

  onEquipmentConfirmed(names: string[]): void {
    const section = this.equipmentSection();
    if (section) {
      if (this.manageInventory()) {
        const spells = names.filter((name) => isUniversalSpell(name));
        const carried = names.filter((name) => !isUniversalSpell(name));
        if (carried.length > MAX_INVENTORY_ITEMS || new Set(spells).size !== spells.length
          || names.some((name) => !this.inventoryItems.some((item) => item.Name === name))) {
          throw new Error('Invalid inventory selection.');
        }
        const previous = new Set([...this.inventoryNames(section), ...this.spellNames()]);
        const previouslyEquipped = equippedItems(this.seedMap().loadout?.equipment ?? section.equipment);
        const kept = (item: Item) => (isAttackMagic(item) && !isUniversalSpell(item)) || names.includes(item.Name);
        const vacated = new Set(previouslyEquipped.filter((item) => !kept(item)).map(equipmentSlot));
        const equipment = previouslyEquipped.filter(kept);
        const slots = new Set(equipment.map(equipmentSlot));
        const view = this.sectionViews().find((candidate) => candidate.section.id === section.id);
        const usable = (item: Item) => !view || this.equipmentLock(item, this.currentClass(view), this.endLevelOf(view)) === null;
        for (const name of names) {
          const item = this.inventoryItems.find((candidate) => candidate.Name === name);
          if (item && usable(item) && (!previous.has(name) || vacated.has(equipmentSlot(item))) && !slots.has(equipmentSlot(item))) {
            equipment.push(item);
            slots.add(equipmentSlot(item));
          }
        }
        const weapon = equipment.find((item) => equipmentSlot(item) === 'Weapon');
        const oldIndex = view ? this.sheetEquippedWeaponIndex(view) : null;
        const occurrence = oldIndex === null || !weapon ? 0
          : this.inventoryNames(section).slice(0, oldIndex).filter((name) => name === weapon.Name).length;
        const matches = carried.flatMap((name, index) => name === weapon?.Name ? [index] : []);
        this.state.setCharacterLoadout(section.id, { inventory: carried, spells, equipment: equipment.map((item) => item.Name),
          equippedWeaponIndex: matches[Math.min(occurrence, matches.length - 1)] ?? null });
      } else {
        this.state.setEquipment(section.id, names);
      }
    }
    this.equipmentSectionId.set(null);
  }

  closePicker(): void {
    this.pickerDialog.set(null);
  }

  onPickerConfirmed(ids: string[]): void {
    const dialog = this.pickerDialog();

    if (dialog?.kind === 'classes') {
      const chosen = new Set(ids.map(Number));
      const current = this.seedMap().availableClassIds;

      current.filter((id) => !chosen.has(id)).forEach((id) => this.state.removeAvailableClass(id));
      [...chosen].filter((id) => !current.includes(id)).forEach((id) => {
        this.state.addAvailableClass(id);
        this.loadMounts(id);
      });
    } else if (dialog?.kind === 'abilities') {
      this.state.setAbilities(dialog.sectionId, ids);
    }

    this.closePicker();
  }

  pickerSummary(names: readonly string[]): string {
    return names.length > 0 ? names.join(', ') : 'None';
  }

  availableClassNames(view: SectionView): string[] {
    return this.availableClasses(view).map((unitClass) => unitClass.name);
  }

  equippedAbilityNames(view: SectionView): string[] {
    return this.equippedAbilities(view).map((ability) => ability.name);
  }

  readonly timelineFocusId = signal<number | null>(null);
  readonly focusedTimeline = computed(
    () => this.sectionViews().find((view) => view.section.id === this.timelineFocusId()) ?? this.sectionViews().at(-1) ?? null,
  );

  readonly sheetUnit = computed(() => {
    const unit = this.summaryUnit();
    return unit ? this.recruitmentData.forUnit(unit.name) : null;
  });
  readonly sheetClasses = computed(() => {
    const view = this.focusedTimeline();
    return view ? this.availableClasses(view) : [];
  });
  readonly sheetClassIds = computed(() => this.sheetClasses().map((entry) => entry.id));
  readonly classGridOpen = signal(false);
  readonly classGridClose = viewChild<ElementRef<HTMLButtonElement>>('classGridClose');
  readonly sheetClassDialog = signal<{ unitClass: UnitClass; sectionId: number; owned: boolean } | null>(null);
  readonly sheetClassError = signal<string | null>(null);

  openSheetClass(unitClass: UnitClass, view: SectionView): void {
    if (!this.api.canUseClass(this.summaryUnit(), unitClass)) return;
    this.classGridOpen.set(false);
    this.sheetClassError.set(null);
    this.sheetClassDialog.set({
      unitClass,
      sectionId: view.section.id,
      owned: this.availableClasses(view).some((entry) => entry.id === unitClass.id) || unitClass.id === this.currentClass(view)?.id,
    });
  }

  readonly sheetClassInitialLevel = computed(() => {
    const dialog = this.sheetClassDialog();
    const view = this.sectionViews().find((entry) => entry.section.id === dialog?.sectionId);
    return Math.min(MAX_LEVEL - 1, view ? this.endLevelOf(view) : this.seedMap().statsLevel);
  });

  confirmSheetClass(action: ClassAction): void {
    const dialog = this.sheetClassDialog();
    const view = this.sectionViews().find((entry) => entry.section.id === dialog?.sectionId);
    if (!dialog || !view) {
      this.sheetClassError.set('This timeline is no longer available.');
      return;
    }
    if (action.mode === 'owned' && action.level === null) {
      this.state.addAvailableClass(dialog.unitClass.id);
      this.sheetClassDialog.set(null);
      return;
    }
    const level = action.level;
    if (level === null) return;
    if (action.mode === 'exam' && level < this.seedMap().statsLevel) {
      this.sheetClassError.set('Use Owned for a class obtained before the starting level.');
      return;
    }
    if (action.mode === 'exam' && !this.examClassUnlocked(dialog.unitClass, level + 1)) {
      this.sheetClassError.set('This class exam is not available at that level.');
      return;
    }
    const error = this.sheetClassConflict(view, level);
    if (error) {
      this.sheetClassError.set(error);
      return;
    }
    if (action.mode !== 'exam') {
      const newlyOwned = action.mode === 'owned' && !this.seedMap().availableClassIds.includes(dialog.unitClass.id);
      if (newlyOwned) this.state.addAvailableClass(dialog.unitClass.id);
      const applied = this.applySheetClass(view, level, {
        classId: dialog.unitClass.id, chance: 100, passed: true, reclass: true,
      });
      if (!applied) {
        if (newlyOwned) this.state.removeAvailableClass(dialog.unitClass.id);
        this.sheetClassError.set('The class change could not be applied to this timeline.');
        return;
      }
      this.loadMounts(dialog.unitClass.id);
      this.sheetClassDialog.set(null);
      return;
    }

    const position = this.sheetClassPosition(view, level);
    if (!position) {
      this.sheetClassError.set('That level is not available on this timeline.');
      return;
    }
    const from = this.positionAfter(position.part, position.afterRowId);
    const slot = from.slot + 1 + Math.max(0, level - this.endLevelOf(view));
    this.sheetClassDialog.set(null);
    this.examDialog.set({
      title: `${dialog.unitClass.name} exam at Lv ${level}`,
      context: `The exam is taken at Lv ${level}; class growths begin at Lv ${level + 1}.`,
      classGroups: [{ label: dialog.unitClass.rank, items: [dialog.unitClass] }],
      floorSuggestions: [],
      reclassGroups: [],
      initial: { classId: dialog.unitClass.id, chance: 100, passed: true },
      initialMode: 'exam',
      canSwitchMode: false,
      strBounds: this.strBoundsAt(slot, null),
      predictExam: this.examPredictor(slot),
      level: level + 1,
      parentId: position.part.section.id,
      afterRowId: position.afterRowId,
      sectionId: null,
      reclassRowId: null,
      inline: false,
      sheetClassAction: { sectionId: view.section.id, level },
    });
  }

  private sheetClassPosition(view: SectionView, level: number): { part: SectionView; afterRowId: number | null } | null {
    const path = this.pathTo(view);
    if (level <= this.seedMap().statsLevel) return { part: path[0].part, afterRowId: null };
    if (level >= this.endLevelOf(view)) return { part: view, afterRowId: view.section.rows.at(-1)?.id ?? null };
    const segment = path.find(({ part, until }) => level >= part.firstLevel && level <= part.firstLevel + until);
    return segment ? { part: segment.part, afterRowId: segment.part.section.rows[level - segment.part.firstLevel]?.id ?? null } : null;
  }

  private sheetClassConflict(view: SectionView, level: number): string | null {
    const position = this.sheetClassPosition(view, level);
    if (!position) return 'That level is not available on this timeline.';
    if (level < this.seedMap().statsLevel) return null;
    const rowIndex = position.afterRowId === null ? -1 : position.part.section.rows.findIndex((row) => row.id === position.afterRowId);
    const row = position.part.section.rows[rowIndex + 1];
    if (level <= this.endLevelOf(view) && (row?.exam || row?.reclassTo !== undefined)) {
      return 'There is already an exam or reclass at that level. Edit it in the timeline first.';
    }
    const path = this.pathTo(view);
    const next = path[path.findIndex(({ part }) => part.section.id === position.part.section.id) + 1]?.part;
    if (next?.section.exam?.afterRowId === position.afterRowId) {
      return 'There is already a branch exam or reclass at that level. Edit it in the timeline first.';
    }
    return null;
  }

  private applySheetClass(view: SectionView, level: number, draft: ExamDraft): boolean {
    const baseLevel = this.seedMap().statsLevel;
    const position = this.sheetClassPosition(view, level);
    if (!position || this.sheetClassConflict(view, level)) return false;
    const root = this.sectionViews()[0];
    if (!this.seedLocked() && level < baseLevel && draft.reclass && view.section.id === root.section.id
      && !this.seedMap().sections.some((entry) => entry.exam?.parentId === root.section.id)
      && !root.section.rows.some((row) => row.exam || row.reclassTo !== undefined)) {
      this.state.setClass(root.section.id, draft.classId);
      return true;
    }

    if (level >= this.endLevelOf(view)) {
      while (this.endLevelOf(this.sectionViews().find((entry) => entry.section.id === view.section.id)!) <= level) {
        this.state.addLevel(view.section.id);
      }
    }
    const updatedView = this.sectionViews().find((entry) => entry.section.id === view.section.id);
    if (!updatedView) return false;
    const updated = this.sheetClassPosition(updatedView, level);
    if (!updated) return false;
    const cut = updated.afterRowId === null ? -1 : updated.part.section.rows.findIndex((row) => row.id === updated.afterRowId);
    const shared = this.seedLocked() || updated.part.section.id !== updatedView.section.id
      || updated.part.section.rows.slice(cut + 1).some((row) => row.exam || row.reclassTo !== undefined)
      || this.seedMap().sections.some((entry) => {
        if (entry.exam?.parentId !== updated.part.section.id) return false;
        const index = entry.exam.afterRowId === null ? -1 : updated.part.section.rows.findIndex((row) => row.id === entry.exam!.afterRowId);
        return index >= cut;
      });
    if (shared || level < baseLevel) {
      const id = this.state.forkClassChange(
        updatedView.section.id, updated.part.section.id, updated.afterRowId, draft, level < baseLevel, this.seedLocked(),
      );
      if (id === null) return false;
      this.timelineFocusId.set(id);
      this.createdBranchId.set(id);
      this.pushLevels(id, null);
      return true;
    }
    const row = updated.part.section.rows[cut + 1];
    if (!row) return false;
    if (draft.reclass) this.state.setReclass(updated.part.section.id, row.id, draft.classId);
    else this.state.setInlineExam(updated.part.section.id, row.id, {
      classId: draft.classId, chance: draft.chance, passed: draft.passed,
      ...(draft.passed && draft.keepClass ? { keepClass: true } : {}),
    });
    this.pushLevels(updated.part.section.id, null);
    return true;
  }
  readonly sheetArts = computed(() => {
    const view = this.focusedTimeline();
    if (!view) return [];
    const upgrades = [...(this.seedMap().loadout?.combatArtUpgrades ?? []), ...this.artUpgradeDraft(),
      ...(this.seedMap().loadout?.combatArts ?? [])];
    const families = new Map<string, ReturnType<typeof learnedOptions>[number]>();
    for (const art of learnedOptions(this.unitName(), this.endLevelOf(view), this.sheetClasses(), 'arts', this.skillRanks())) {
      const family = abilityFamily(art.name);
      const previous = families.get(family.key);
      if (!previous || (isWeaponCombatArt(art.name)
        ? family.order < abilityFamily(previous.name).order
        : family.order > abilityFamily(previous.name).order)) families.set(family.key, art);
    }
    return [...families.values()].map((art) => {
      const family = abilityFamily(art.name);
      if (!isWeaponCombatArt(art.name)) return art;
      const upgraded = (combatArtData as AbilityCardEntry[]).filter((entry) =>
        upgrades.includes(entry.name) && abilityFamily(entry.name).key === family.key)
        .reduce((current, entry) => abilityFamily(entry.name).order > abilityFamily(current.name).order ? entry : current, art);
      return { ...art, name: upgraded.name, description: upgraded.description };
    });
  });
  readonly artUpgradeDraft = signal<string[]>([]);

  closeSheetPicker(): void {
    this.sheetPicker.set(null);
    this.artUpgradeDraft.set([]);
  }
  readonly sheetMagic = computed(() => {
    const view = this.focusedTimeline();
    if (!view) return [];
    const learned = learnedMagic(this.unitName(), this.endLevelOf(view), this.currentClass(view), this.skillRanks());
    const known = this.spellNames().flatMap((name): LearnedMagic[] => {
      const item = ITEMS.find((candidate) => candidate.Name === name);
      return item && !learned.some((spell) => spell.name === name)
        ? [{ name, description: item.Description, item, attack: true, usable: true }] : [];
    });
    return [...learned, ...known].sort((first, second) => first.name.localeCompare(second.name));
  });
  readonly sheetPickerGroups = computed<PickerGroup[]>(() => {
    const view = this.focusedTimeline();
    if (!view) return [];
    if (this.sheetPicker() === 'arts') {
      const groups = new Map<string, PickerItem[]>();
      for (const art of this.sheetArts()) {
        const category = art.category ?? 'Other';
        const items = groups.get(category) ?? [];
        items.push({ id: art.name, name: art.name, description: art.description,
          family: abilityFamily(art.name).key });
        groups.set(category, items);
      }
      return [...new Set(combatArtData.map((art) => art.category))]
        .filter((label) => groups.has(label))
        .map((label) => ({ label, tab: label, items: groups.get(label)! }));
    }
    const pool = this.abilityPool(view.section);
    const groups = new Map<string, PickerItem[]>();
    for (const entry of pool.values()) {
      if (entry.locked) continue;
      const category = entry.category ?? 'Class & Personal';
      const items = groups.get(category) ?? [];
      items.push({ id: entry.name, name: entry.name, description: entry.description,
        family: abilityFamily(entry.name).key });
      groups.set(category, items);
    }
    return [...SKILL_KEYS.map((skill) => SKILL_LABELS[skill]), 'Class & Personal']
      .filter((label) => groups.has(label))
      .map((label) => ({ label, tab: label, items: groups.get(label)! }));
  });
  readonly sheetPickerTabs = computed(() => ['ALL', ...this.sheetPickerGroups().map((group) => group.label)]);

  sheetPickerTabIcon(tab: string, selected: boolean): string | null {
    if (tab === 'Class & Personal') return 'icons/equipment/shield.png';
    if (this.sheetPicker() === 'arts') return combatArtIconUrl(tab);
    const skill = SKILL_KEYS.find((skill) => SKILL_LABELS[skill] === tab);
    return skill ? skillIconUrl(skill, selected ? 'good' : 'neutral') : null;
  }

  readonly sheetPickerSelected = computed(() => {
    const view = this.focusedTimeline();
    if (!view) return [];
    const names = this.sheetPicker() === 'arts' ? this.sheetCombatArts().map((art) => art.name) : this.abilityNames(view);
    const available = new Set(this.sheetPickerGroups().flatMap((group) => group.items.map((item) => item.id)));
    return names.filter((name) => available.has(name));
  });

  abilityPool(section: SeedSection): Map<string, AbilityPoolEntry> {
    const map = this.seedMap();
    const classIds = availableClassIds(map, section, []);
    const start = map.sections[0]?.classId;
    if (start != null) classIds.add(start);
    const base = this.classes().find((unitClass) => unitClass.name === ALWAYS_AVAILABLE_CLASS);
    if (base) classIds.add(base.id);
    const ranks = this.skillRanks();
    const pool = new Map<string, AbilityPoolEntry>();
    const view = this.sectionViews().find((candidate) => candidate.section.id === section.id);
    for (const option of learnedOptions(this.unitName(), view ? this.endLevelOf(view) : map.statsLevel,
      this.classes().filter((unitClass) => classIds.has(unitClass.id)), 'abilities')) {
      const { skill, rank } = option;
      pool.set(option.name, { name: option.name, description: option.description,
        kind: option.category === 'Personal' ? 'character' : skill ? 'skill' : 'mastery',
        ...(skill ? { category: SKILL_LABELS[skill] } : {}),
        ...(skill && rank && !meetsSkillRank(ranks[skill] ?? 'E', rank)
          ? { locked: `Requires ${SKILL_LABELS[skill]} rank ${rank}.` } : {}) });
    }
    const families = new Map<string, AbilityPoolEntry>();
    const selected = map.loadout?.abilities ?? section.abilities;
    for (const entry of pool.values()) {
      const family = abilityFamily(entry.name);
      const previous = families.get(family.key);
      if (!previous || (!entry.locked && (previous.locked || family.order > abilityFamily(previous.name).order))) {
        families.set(family.key, entry);
      }
    }
    for (const entry of pool.values()) {
      const current = families.get(abilityFamily(entry.name).key)!;
      if (entry.name !== current.name && !selected.includes(entry.name)) pool.delete(entry.name);
      else if (entry.name !== current.name && !entry.locked) pool.delete(entry.name);
    }
    return pool;
  }

  confirmSheetPicker(names: string[]): void {
    const view = this.focusedTimeline();
    const known = new Set(this.sheetPickerGroups().flatMap((group) => group.items.map((item) => item.id)));
    if (names.some((name) => !known.has(name))) throw new Error('Only unlocked abilities and combat arts can be selected.');
    if (view) this.state.setCharacterLoadout(view.section.id,
      this.sheetPicker() === 'arts' ? { combatArts: names,
        combatArtUpgrades: [...new Set([...(this.seedMap().loadout?.combatArtUpgrades ?? []),
          ...(this.seedMap().loadout?.combatArts ?? []).filter((name) => abilityFamily(name).order > 0),
          ...this.artUpgradeDraft()].filter(isWeaponCombatArt))] } : { abilities: names });
    this.closeSheetPicker();
  }

  sheetArtCard(entry: PickerItem): AbilityCardEntry {
    const art = combatArtData.find((art) => art.name === entry.name);
    if (!art) throw new Error(`Unknown combat art: ${entry.name}`);
    return art;
  }

  sheetArtVariants(entry: PickerItem): AbilityCardEntry[] {
    if (!isWeaponCombatArt(entry.name)) return [];
    const family = abilityFamily(entry.name);
    return combatArtData.filter((art) => abilityFamily(art.name).key === family.key
      && abilityFamily(art.name).order >= family.order)
      .sort((a, b) => abilityFamily(a.name).order - abilityFamily(b.name).order);
  }

  changeSheetArtVariant(entry: PickerItem, name: string, picker: PickerDialogComponent): void {
    if (name === entry.name) return;
    if (!this.sheetArtVariants(entry).some((art) => art.name === name)) {
      throw new Error('This combat art cannot be upgraded to the selected version.');
    }
    this.artUpgradeDraft.update((names) => [...names, name]);
    picker.picked.update((names) => names.map((current) => current === entry.id ? name : current));
  }

  sheetItemIcon(item: Item): string | null {
    const skill = itemSkill(item);
    return equipmentIconUrl(item, true) ?? (skill ? skillIconUrl(skill) : null);
  }

  toggleSheetMagic(view: SectionView, item: Item): void {
    const equipped = this.sheetWeapon(view)?.Name === item.Name;
    if (!equipped && this.itemLock(item)) return;
    const equipment = this.equipmentNames(view).filter((name) => {
      const current = ITEMS.find((entry) => entry.Name === name);
      return current && equipmentSlot(current) !== 'Weapon';
    });
    this.state.setCharacterLoadout(view.section.id, {
      inventory: [...this.inventoryNames(view.section)],
      equipment: equipped ? equipment : [...equipment, item.Name],
      equippedWeaponIndex: null,
    });
  }

  sheetEquippedWeaponIndex(view: SectionView): number | null {
    const inventory = this.inventoryNames(view.section);
    const name = this.sheetWeapon(view)?.Name;
    const selected = this.seedMap().loadout?.equippedWeaponIndex;
    if (selected != null && inventory[selected] === name) return selected;
    const index = inventory.findIndex((entry) => entry === name);
    return index < 0 ? null : index;
  }

  sheetItemEquipped(view: SectionView, item: Item, index: number): boolean {
    return equipmentSlot(item) === 'Weapon' ? this.sheetEquippedWeaponIndex(view) === index
      : this.equipmentNames(view).includes(item.Name);
  }

  selectSheetItem(view: SectionView, item: Item, inventoryIndex?: number): void {
    const index = inventoryIndex ?? (this.sheetWeapon(view)?.Name === item.Name
      ? this.sheetEquippedWeaponIndex(view) : this.inventoryNames(view.section).indexOf(item.Name));
    const equipped = index === null ? this.sheetWeapon(view)?.Name === item.Name : this.sheetItemEquipped(view, item, index);
    if (!equipped && this.itemLock(item)) return;
    const equipment = equippedItems(this.equipmentNames(view))
      .filter((current) => equipmentSlot(current) !== equipmentSlot(item))
      .map((current) => current.Name);
    this.state.setCharacterLoadout(view.section.id, {
      inventory: [...this.inventoryNames(view.section)],
      equipment: equipped ? equipment : [...equipment, item.Name],
      ...(equipmentSlot(item) === 'Weapon' ? { equippedWeaponIndex: equipped ? null : index } : {}),
    });
  }

  sheetStats(view: SectionView): { combat: MapperSheetStat[]; rating: MapperSheetStat; basic: MapperSheetStat[] } | null {
    const totals = this.endStatsOf(view);
    if (totals.some((entry) => entry.value === null)) return null;
    const statOf = (index: number) => totals[index];
    const stats = toGrowth(Object.fromEntries(this.statKeys.map((stat, index) => [stat, statOf(index).value])));
    const classStats = toGrowth(Object.fromEntries(this.statKeys.map((stat, index) =>
      [stat, (statOf(index).baseValue ?? 0) + (statOf(index).appliedClassBonus ?? 0)])));
    const unitClass = this.currentClass(view);
    const equipment = this.activeEquipment(view).map((item) => item.Name);
    const combat = battleCombatStats(stats, equipment, this.sheetCombatAbilities(view, unitClass),
      unitClass, buildFromStrength(stats.str) + this.summaryMovementBonus(view, 'bld'));
    const baseline = battleCombatStats(classStats, equipment, [], unitClass, buildFromStrength(classStats.str), false);
    const attackLabel = !combat.armed ? 'Atk' : combat.mystical ? 'Mys' : 'Phys';
    const combatRow = (key: Exclude<SheetCombatKey, 'range'>, label: string): MapperSheetStat => {
      const current = combat[key] as number | null;
      const base = baseline[key] as number | null;
      const modifier = current !== null && base !== null ? current - base : 0;
      return {
        key, label, value: current === null ? '--' : String(current), boosted: hasStatBonus(modifier),
        title: current === null ? undefined : `Base Value ${base}; Modifier ${modifier >= 0 ? '+' : ''}${modifier}`,
        description: key === 'attack' ? SHEET_ATTACK_DESCRIPTIONS[attackLabel] : SHEET_COMBAT_DESCRIPTIONS[key],
        breakdown: current === null || base === null ? undefined : compactBreakdown(base, 0, 0, modifier),
      };
    };
    const summary = this.summaryTotals(view);
    return {
      combat: [
        combatRow('attack', attackLabel),
        combatRow('prt', 'Prt'),
        combatRow('attackSpeed', 'AS'),
        combatRow('rsl', 'Rsl'),
        combatRow('hit', 'Hit'),
        combatRow('avo', 'Avo'),
        combatRow('crit', 'Crit'),
        combatRow('ddg', 'Ddg'),
        { key: 'range', label: 'Rng', value: combat.range, description: SHEET_COMBAT_DESCRIPTIONS.range,
          breakdown: compactBreakdown(combat.range) },
      ],
      rating: combatRow('rating', 'Rating'),
      basic: SHEET_STAT_KEYS.map((stat) => {
        const total = summary[this.statKeys.indexOf(stat)];
        const detail = totals[this.statKeys.indexOf(stat)];
        return { key: stat, label: this.statLabels[stat], value: String(total.value), title: total.title, boosted: total.boosted,
          description: SHEET_BASIC_DESCRIPTIONS[stat],
          breakdown: compactBreakdown(detail.baseValue ?? 'unknown', detail.shownClassBonus, detail.assignedBonus, detail.modifierBonus, '',
            detail.baseValue !== null && detail.baseValue + detail.shownClassBonus + detail.assignedBonus + detail.modifierBonus < 0) };
      }),
    };
  }

  readonly sheetPages = computed(() => SHEET_PAGES.filter((page) => page.key !== 'unique' || !!this.sheetUnit()?.blaze));
  readonly activeSheetPage = computed<MapperSheetPage>(() =>
    this.sheetPages().some((page) => page.key === this.sheetPage()) ? this.sheetPage() : 'stats');
  readonly sheetPageLabel = computed(() => SHEET_PAGES.find((page) => page.key === this.activeSheetPage())!.label);
  readonly summaryTabs = computed(() => SUMMARY_TABS.filter((tab) => tab.key !== 'blaze' || !!this.sheetUnit()?.blaze));
  readonly activeSummaryTab = computed<SummaryTab>(() =>
    this.summaryTabs().some((tab) => tab.key === this.summaryTab()) ? this.summaryTab() : 'table');
  readonly summaryBloodmarks = computed<SummaryBloodmark[]>(() => (this.sheetUnit()?.bloodmarks ?? [])
    .map((mark) => ({ name: mark.name, description: mark.description, icon: bloodmarkIconUrl(mark.name) })));

  selectSummaryTab(key: string): void {
    const tab = this.summaryTabs().find((option) => option.key === key);
    if (tab) this.summaryTab.set(tab.key);
  }

  identityCombat(stats: MapperSheetStat[]): MapperSheetStat[] {
    return IDENTITY_COMBAT_KEYS.map((key) => stats.find((stat) => stat.key === key)!);
  }

  tableCombat(stats: MapperSheetStat[], rating: MapperSheetStat): MapperSheetStat[] {
    return [...stats.filter((stat) => !IDENTITY_COMBAT_KEYS.includes(stat.key)), rating];
  }

  stepSheetPage(direction: 1 | -1): void {
    const pages = this.sheetPages();
    const index = pages.findIndex((page) => page.key === this.activeSheetPage());
    this.sheetPage.set(pages[(index + direction + pages.length) % pages.length].key);
  }

  sheetTimelineStep(direction: 1 | -1): SectionView | null {
    const views = this.sectionViews();
    const focus = this.focusedTimeline();
    const index = focus ? views.findIndex((view) => view.section.id === focus.section.id) : -1;
    return index < 0 ? null : views[index + direction] ?? null;
  }

  stepSheetTimeline(direction: 1 | -1): void {
    const target = this.sheetTimelineStep(direction);
    if (target) this.timelineFocusId.set(target.section.id);
  }

  sheetDurability(item: Item): string | null {
    const value = String(item.Durability).trim();
    return /^\d+$/.test(value) ? `${value}/ ${value}` : null;
  }

  sheetWeapon(view: SectionView): Item | null {
    return equippedItems(this.equipmentNames(view)).find((item) => equipmentSlot(item) === 'Weapon') ?? null;
  }

  sheetItems(view: SectionView): (Item | null)[] {
    return padded(this.sheetEquipment(view).filter((item) => !isAttackMagic(item)), MAX_INVENTORY_ITEMS);
  }

  sheetClassAbilities(view: SectionView): (ClassAbility | null)[] {
    const abilities = classAbilitiesFor(this.currentClass(view));
    return padded(abilities, Math.max(CLASS_ABILITY_SLOTS, abilities.length));
  }

  sheetEquippedAbilities(view: SectionView): (string | null)[] {
    return padded(this.abilityNames(view), MAX_EQUIPPED_ABILITIES);
  }

  sheetAbilityDescription(name: string): string {
    const view = this.focusedTimeline();
    return this.unitAbilities().find((ability) => ability.name === name)?.description
      ?? (view ? this.abilityPool(view.section).get(name)?.description : undefined)
      ?? 'This character cannot learn this ability.';
  }

  sheetCombatArtSlots(view: SectionView): (AbilityCardEntry | null)[] {
    const arts = this.sheetCombatArts();
    return padded(arts, Math.max(combatArtLimit(this.currentClass(view)), arts.length));
  }

  sheetCombatArtUsable(view: SectionView, art: AbilityCardEntry): boolean {
    const skill = weaponCombatArtSkill(art.category);
    return !skill || !!this.currentClass(view)?.skills[skill];
  }

  sheetHasMagic(attack: boolean): boolean {
    return this.sheetMagic().some((spell) => spell.attack === attack);
  }

  openSheetCompanion(view: SectionView): void {
    const unitClass = this.currentClass(view);
    if (unitClass && isMountedClass(unitClass.name)) {
      const last = view.section.rows.length - 1;
      if (this.rowMount(view, last).mount) {
        const rowIndex = view.previewExamRowIndex ?? view.previewMountRowIndex ?? last;
        const source = this.sectionViews().find((candidate) => candidate.section.id === view.section.id);
        const rowId = rowIndex < 0 ? null : source?.section.rows[rowIndex]?.id;
        if (rowId !== undefined) this.sheetMountTarget.set({ sectionId: view.section.id, rowId, level: this.endLevelOf(view) });
      }
      return;
    }
    this.battalionSectionId.set(view.section.id);
  }

  onSheetMountChange(view: SectionView, rowIndex: number, mountId: number | null): void {
    if (rowIndex < 0) this.onMountChange(view, mountId);
    else this.onRowMountChange(view, rowIndex, mountId);
  }

  onSheetMountLevelChange(view: SectionView, rowIndex: number, level: string): void {
    if (rowIndex < 0) this.onMountLevelChange(view, level);
    else this.onRowMountLevelChange(view, rowIndex, level);
  }

  sheetArtCards(view: SectionView): AbilityCardEntry[] {
    const blaze = this.sheetUnit()?.blaze;
    const hp = this.endStatsOf(view)[this.statKeys.indexOf('hp')].value;
    return (blaze?.arts ?? []).map((art, id) => ({
      id, name: art.name, description: art.description, isCombatArt: true,
      icon: blazeIconUrl(blaze?.type?.name),
      headingStat: art.hpCost ? {
        label: 'HP Cost',
        value: blazeHpCost(art.hpCost, blaze?.type?.name, hp),
        hideLabel: true,
      } : null,
      effectiveTypes: art.effectiveType,
      statColumns: [
        [{ label: art.damageType || 'Atk', value: art.atk || '--' }, { label: 'Hit', value: art.hit || '--' },
          { label: 'Crit', value: art.crit || '--' }, { label: 'Rng', value: art.range || '--' }],
        [{ label: 'Blaze', value: art.blazeCost || '--' }, { label: 'Req', value: art.req || '--' }],
      ],
    }));
  }

  sheetCombatArts(): AbilityCardEntry[] {
    const catalog = combatArtData as AbilityCardEntry[];
    return (this.seedMap().loadout?.combatArts ?? []).map((name, id) => {
      const learned = this.sheetArts().find((entry) => abilityFamily(entry.name).key === abilityFamily(name).key);
      const art = catalog.find((entry) => entry.name === (learned?.name ?? name));
      return art ? { ...art, id } : { id, name, description: 'Unavailable at the current level.', isCombatArt: true };
    });
  }

  private readonly branchPoints = computed(
    () =>
      new Set(
        this.seedMap()
          .sections.filter((section) => section.exam)
          .map((section) => branchKey(section.exam!.parentId, section.exam!.afterRowId)),
      ),
  );

  mountsForClass(classId: number | null): Mount[] {
    return classId === null ? [] : (this.mountsByClass().get(classId) ?? []);
  }

  mountItems(classId: number | null, selectedId: number | null | undefined): Mount[] {
    return this.spoilers.filterKeeping(this.mountsForClass(classId), selectedId);
  }

  private resolveMount(classId: number | null, mountId: number | null): Mount | null {
    const options = this.mountsForClass(classId);

    return options.find((m) => m.id === mountId) ?? options.at(0) ?? null;
  }

  bondLevelsOf(mount: Mount | null): readonly MountBondLevel[] {
    return mount?.bondLevels ?? [];
  }

  levelOf(view: SectionView, index: number): number {
    return view.firstLevel + index;
  }

  className(classId: number | null): string {
    return this.classes().find((c) => c.id === classId)?.name ?? 'Unknown class';
  }

  examLabel(view: SectionView): string {
    return view.section.exam?.passed ? 'Exam' : 'Skip';
  }

  private isComplete(view: SectionView): boolean {
    const map = this.seedMap();

    return map.unitId !== null && view.classId !== null;
  }

  canTakeExam(view: SectionView | null): boolean {
    return view !== null && this.isComplete(view);
  }

  canOpenRng(): boolean {
    const seed = this.sectionViews()[0];

    return seed !== undefined && this.isComplete(seed);
  }

  canAppendExam(view: SectionView | null): boolean {
    return view !== null && (this.hasFoundSeed() || this.endLevelOf(view) >= MAX_LEVEL
      ? this.canTakeExam(view) && this.pathTo(view).some(({ until }) => until >= 0)
      : this.canTakeExamAt(view, this.endLevelOf(view)));
  }

  appendExamHint(view: SectionView | null): string {
    if (!view || !this.canTakeExam(view)) {
      return 'Pick a unit and class first';
    }

    if (this.hasFoundSeed() || this.endLevelOf(view) >= MAX_LEVEL) {
      return 'Choose a level on this timeline for an exam or reclass';
    }

    const next = this.endLevelOf(view) + 1;

    if (next > MAX_LEVEL) {
      return `There is no level after Lv ${MAX_LEVEL}`;
    }

    return `Add a Lv ${next} to ${view.title} that starts with an exam or a reclass`;
  }

  hasExamAfter(view: SectionView, row: SeedRow | null): boolean {
    return this.branchPoints().has(branchKey(view.section.id, row?.id ?? null));
  }

  private rowBefore(view: SectionView, rowIndex: number): SeedRow | null {
    return rowIndex <= 0 ? null : (view.section.rows[rowIndex - 1] ?? null);
  }

  hasExamAt(view: SectionView, rowIndex: number): boolean {
    return this.hasExamAfter(view, this.rowBefore(view, rowIndex));
  }

  canTakeExamAtRow(view: SectionView, rowIndex: number): boolean {
    return this.canTakeExam(view);
  }

  examSectionAt(view: SectionView, rowIndex: number): SectionView | null {
    const before = this.rowBefore(view, rowIndex)?.id ?? null;

    return (
      this.sectionViews().find(
        (candidate) =>
          candidate.section.exam?.parentId === view.section.id &&
          candidate.section.exam.afterRowId === before,
      ) ?? null
    );
  }

  isBranchRow(view: SectionView, rowIndex: number): boolean {
    return this.hasExamAt(view, rowIndex) || this.hasExamAt(view, rowIndex + 1);
  }

  canRemoveSection(view: SectionView): boolean {
    return (
      view.section.exam !== null &&
      !this.seedMap().sections.some((section) => section.exam?.parentId === view.section.id)
    );
  }

  // --- comparators -------------------------------------------------------

  comparatorClasses(view: SectionView, comparator: SeedComparator): UnitClass[] {
    const taken = new Set<number>();

    for (const other of view.section.comparators) {
      if (other.id !== comparator.id && other.classId !== null) {
        taken.add(other.classId);
      }
    }

    return this.availableClasses(view).filter(
      (c) => c.id !== view.classId && !taken.has(c.id),
    );
  }

  canAddComparator(view: SectionView): boolean {
    if (!this.isComplete(view)) {
      return false;
    }

    return view.section.comparators.length < this.availableClasses(view).length - 1;
  }

  hasComparison(view: SectionView): boolean {
    return view.section.comparators.some((comparator) => comparator.classId !== null);
  }

  comparatorMountOf(comparator: SeedComparator): Mount | null {
    return this.resolveMount(comparator.classId, comparator.mountId);
  }

  comparatorMountLevel(comparator: SeedComparator): number | null {
    return bondLevelOf(this.comparatorMountOf(comparator), comparator.mountLevel)?.level ?? null;
  }

  comparatorGrowth(comparator: SeedComparator, level: number): GrowthRates {
    return this.combine(
      this.seedMap().unitId,
      comparator.classId,
      this.comparatorMountOf(comparator),
      comparator.mountLevel,
      level,
    );
  }

  // --- roll inference ----------------------------------------------------

  private blocksOf(view: SectionView): { growthOf: (rowIndex: number) => GrowthRates; rows: SeedRow[] }[] {
    const blocks: { growthOf: (rowIndex: number) => GrowthRates; rows: SeedRow[] }[] = [];

    if (view.classId !== null) {
      blocks.push({
        growthOf: (rowIndex) => this.rowGrowth(view, rowIndex) ?? view.growth,
        rows: view.section.rows,
      });
    }

    for (const comparator of view.section.comparators) {
      if (comparator.classId !== null) {
        blocks.push({
          growthOf: (rowIndex) => this.comparatorGrowth(comparator, this.levelOf(view, rowIndex)),
          rows: comparator.rows,
        });
      }
    }

    return blocks;
  }

  private readonly hitCeilings = computed(() => {
    const ceilings = new Map<number, (number | null)[]>();
    const readings = new Map<number, number>();

    const lower = (slot: number, statIndex: number, growth: number) => {
      let perStat = ceilings.get(slot);

      if (!perStat) {
        perStat = this.statKeys.map(() => null);
        ceilings.set(slot, perStat);
      }

      const current = perStat[statIndex];
      perStat[statIndex] = current === null ? growth : Math.min(current, growth);
    };

    for (const view of this.sectionViews()) {
      for (const block of this.blocksOf(view)) {
        block.rows.forEach((row, rowIndex) => {
          if (!isReliable(row)) {
            return;
          }

          const slot = this.slotOf(view, rowIndex);
          readings.set(slot, (readings.get(slot) ?? 0) + 1);

          this.statKeys.forEach((stat, statIndex) => {
            if (row.marks[stat] > 0) {
              lower(slot, statIndex, block.growthOf(rowIndex)[stat]);
            }
          });
        });
      }

      view.section.rows.forEach((row, rowIndex) => {
        if (row.exam?.passed) {
          lower(this.slotOf(view, rowIndex) - 1, STR_INDEX, row.exam.chance);
        }
      });

      const exam = view.section.exam;

      if (exam?.passed && view.exam) {
        lower(view.exam.slot, STR_INDEX, exam.chance);
      }
    }

    return { ceilings, readings };
  });

  effectiveRow(growth: GrowthRates | null, row: SeedRow, slot: number): EffectiveRow {
    const { ceilings: bySlot, readings } = this.hitCeilings();
    const ceilings = (readings.get(slot) ?? 0) >= MIN_READINGS_TO_FILL ? bySlot.get(slot) : undefined;
    const marks = { ...row.marks };
    const auto = {} as Record<StatKey, boolean>;

    this.statKeys.forEach((stat, statIndex) => {
      const rate = growth?.[stat] ?? null;
      const ceiling = ceilings?.[statIndex] ?? null;
      const known =
        rate !== null && row.marks[stat] === 0 && ceiling !== null && rate >= ceiling;

      auto[stat] = known;

      if (known || (rate !== null && rate >= 100 && row.marks[stat] === 0)) {
        marks[stat] = 1;
      }
    });

    return { marks, auto };
  }

  private readonly observationsBySlot = computed(() => {
    const observations = new Map<number, TaggedObservation[][]>();
    const uncertain = new Set<number>();

    const add = (slot: number, statIndex: number, observation: TaggedObservation) => {
      let perStat = observations.get(slot);

      if (!perStat) {
        perStat = this.statKeys.map(() => []);
        observations.set(slot, perStat);
      }

      perStat[statIndex].push(observation);
    };

    for (const view of this.sectionViews()) {
      for (const block of this.blocksOf(view)) {
        block.rows.forEach((row, rowIndex) => {
          const slot = this.slotOf(view, rowIndex);

          if (!isReliable(row)) {
            uncertain.add(slot);
            return;
          }

          const growth = block.growthOf(rowIndex);
          const { marks } = this.effectiveRow(growth, row, slot);

          this.statKeys.forEach((stat, statIndex) =>
            add(slot, statIndex, {
              growth: growth[stat],
              hit: marks[stat] > 0,
              examOf: null,
            }),
          );
        });
      }

      const exam = view.section.exam;

      if (exam && view.exam) {
        add(view.exam.slot, STR_INDEX, {
          growth: exam.chance,
          hit: exam.passed,
          examOf: view.section.id,
        });
      }

      view.section.rows.forEach((row, rowIndex) => {
        if (row.exam) {
          add(this.slotOf(view, rowIndex) - 1, STR_INDEX, {
            growth: row.exam.chance,
            hit: row.exam.passed,
            examOf: -row.id,
          });
        }
      });
    }

    return { observations, uncertain };
  });

  private readonly rollsBySlot = computed(() => {
    const rolls = new Map<number, RollEstimate[]>();
    const { observations, uncertain } = this.observationsBySlot();

    for (const [slot, perStat] of observations) {
      rolls.set(
        slot,
        perStat.map((list) => (list.length === 0 && uncertain.has(slot) ? UNKNOWN_ROLL : estimateRoll(list))),
      );
    }

    for (const slot of uncertain) {
      if (!rolls.has(slot)) {
        rolls.set(slot, this.statKeys.map(() => UNKNOWN_ROLL));
      }
    }

    return rolls;
  });

  rollsAt(slot: number): RollEstimate[] {
    return this.rollsBySlot().get(slot) ?? NO_ROLLS;
  }

  private strBoundsAt(slot: number, ignoreExamOf: number | null): RollBounds {
    const readings = this.observationsBySlot().observations.get(slot)?.[STR_INDEX] ?? [];

    return rollBounds(
      readings.filter((reading) => ignoreExamOf === null || reading.examOf !== ignoreExamOf),
    );
  }

  // --- stats -------------------------------------------------------------

  private gainsOf(
    view: SectionView,
    growthOf: (rowIndex: number) => GrowthRates | null,
    rows: SeedRow[],
    until: number,
    initial: GrowthRates,
  ): GrowthRates {
    let gains = { ...initial };

    for (let index = 0; index <= until && index < rows.length; index++) {
      const { marks } = this.effectiveRow(growthOf(index), rows[index], this.slotOf(view, index));

      for (const stat of this.statKeys) {
        gains[stat] += marks[stat];
      }
      gains = this.capGains(sumGrowth(gains, boosterStats(view.section.boosters?.find((use) => use.rowId === rows[index].id)?.counts ?? {})));
    }

    return gains;
  }

  private readonly progress = computed(() => {
    const result = new Map<number, SectionProgress>();
    const views = this.sectionViews();

    for (const view of views) {
      const exam = view.section.exam;
      let start: SectionStart = NO_START;

      if (exam) {
        const parent = result.get(exam.parentId);
        const parentView = views.find((candidate) => candidate.section.id === exam.parentId);
        const until = parentView?.section.rows.findIndex((row) => row.id === exam.afterRowId) ?? -1;
        const carried = (until >= 0 ? parent?.after[until] : undefined) ?? parent?.start ?? NO_START;
        const examBoost = exam.passed && !exam.reclass ? this.floorBoost(exam.classId, carried.gains) : ZERO_GROWTH;

        start = {
          gains: this.capGains(sumGrowth(carried.gains, examBoost)),
          floorBoosts: sumGrowth(carried.floorBoosts, examBoost),
          examBoost,
        };
      }

      start = {
        ...start,
        gains: this.capGains(sumGrowth(start.gains, boosterStats(view.section.boosters?.find((use) => use.rowId === null)?.counts ?? {}))),
      };

      let gains = start.gains;
      let floorBoosts = start.floorBoosts;
      const after: Progress[] = [];
      const boosts: GrowthRates[] = [];

      view.section.rows.forEach((row, rowIndex) => {
        const boost = row.exam?.passed ? this.floorBoost(row.exam.classId, gains) : ZERO_GROWTH;
        const { marks } = this.effectiveRow(this.rowGrowth(view, rowIndex), row, this.slotOf(view, rowIndex));

        gains = this.capGains(sumGrowth(gains, boost, toGrowth(marks),
          boosterStats(view.section.boosters?.find((use) => use.rowId === row.id)?.counts ?? {})));
        floorBoosts = sumGrowth(floorBoosts, boost);
        boosts.push(boost);
        after.push({ gains, floorBoosts });
      });

      result.set(view.section.id, { start, after, boosts });
    }

    return result;
  });

  private floorBoost(classId: number | null, gains: GrowthRates): GrowthRates {
    const unitClass = this.classes().find((c) => c.id === classId);
    const boost = { ...ZERO_GROWTH };

    if (!unitClass || !canReceiveClassFloor(this.unitName(), unitClass.name)) {
      return boost;
    }

    const base = this.seedMap().startStats;
    const startingClass = this.startingClass();

    for (const stat of this.statKeys) {
      const start = base[stat];

      if (start !== null) {
        const own = start - (startingClass?.bonusStats[stat] ?? 0) + gains[stat];
        boost[stat] = Math.max(0, Math.min(MAX_BASE_STATS[stat], unitClass.classFloorStats[stat]) - own);
      }
    }

    return boost;
  }

  private capGains(gains: GrowthRates): GrowthRates {
    const base = this.seedMap().startStats;
    const bonus = this.startingClass()?.bonusStats;
    return Object.fromEntries(this.statKeys.map((stat) => {
      const start = base[stat];
      const limit = start === null ? Infinity : Math.max(0, MAX_BASE_STATS[stat] - (start - (bonus?.[stat] ?? 0)));
      return [stat, Math.min(limit, gains[stat])];
    })) as GrowthRates;
  }

  battalionOf(view: SectionView): Battalion | null {
    return this.battalions().find((battalion) => battalion.id === view.section.battalionId) ?? null;
  }

  battalionHint(view: SectionView): string {
    const unitClass = this.classes().find((candidate) => candidate.id === this.rowClassId(view, view.section.rows.length - 1));
    return unitClass && isMountedClass(unitClass.name)
      ? 'Not counted: the class is mounted at this level'
      : 'Battalion bonuses share the +10 per-stat limit with other non-class bonuses';
  }

  onBattalionChange(view: SectionView, value: string): void {
    const battalion = this.battalions().find((candidate) => String(candidate.id) === value);
    this.state.setBattalion(view.section.id, battalion?.id ?? null);
  }

  examBoostOf(view: SectionView): GrowthRates {
    return this.sectionStart(view).examBoost;
  }

  inlineBoostOf(view: SectionView, rowIndex: number): GrowthRates {
    return this.progress().get(view.section.id)?.boosts[rowIndex] ?? ZERO_GROWTH;
  }

  hasInlineBoost(view: SectionView, rowIndex: number): boolean {
    const boost = this.inlineBoostOf(view, rowIndex);

    return this.statKeys.some((stat) => boost[stat] > 0);
  }

  inlineBoostTitle(view: SectionView, row: SeedRow, rowIndex: number, stat: StatKey): string {
    const unitClass = this.classes().find((c) => c.id === row.exam?.classId);
    const floor = unitClass?.classFloorStats[stat] ?? 0;

    return `+${this.inlineBoostOf(view, rowIndex)[stat]} to reach ${unitClass?.name ?? 'the class'}'s base ${this.statLabels[stat]} of ${floor}`;
  }

  examBoostTitle(view: SectionView, stat: StatKey): string {
    const unitClass = this.classes().find((c) => c.id === view.section.exam?.classId);
    const floor = unitClass?.classFloorStats[stat] ?? 0;

    return `+${this.examBoostOf(view)[stat]} to reach ${unitClass?.name ?? 'the class'}'s base ${this.statLabels[stat]} of ${floor}`;
  }

  private sectionStart(view: SectionView): SectionStart {
    return this.progress().get(view.section.id)?.start ?? NO_START;
  }

  startStatsOf(view: SectionView): StatTotal[] {
    const start = this.sectionStart(view);

    return this.totals(
      start.gains,
      start.floorBoosts,
      view.classId,
      view.classId === null ? null : ridden(view.mount, view.mountLevel),
      view.section,
      this.startLevelOf(view),
    );
  }

  statRoomAt(view: SectionView, rowIndex: number, stat: StatKey): number {
    const start = this.seedMap().startStats[stat];
    if (start === null) return MAX_BASE_STATS[stat];
    const progress = rowIndex > 0
      ? this.progress().get(view.section.id)?.after[rowIndex - 1] ?? this.sectionStart(view)
      : this.sectionStart(view);
    const base = start - (this.startingClass()?.bonusStats[stat] ?? 0) + progress.gains[stat];
    return Math.max(0, MAX_BASE_STATS[stat] - base);
  }

  isStatCappedAt(view: SectionView, rowIndex: number, stat: StatKey): boolean {
    return this.statRoomAt(view, rowIndex, stat) === 0;
  }

  isStatLockedAt(view: SectionView, rowIndex: number, stat: StatKey): boolean {
    if (this.seedLocked()) return true;
    const growth = this.rowGrowth(view, rowIndex)?.[stat] ?? 0;
    const room = this.statRoomAt(view, rowIndex, stat);
    return room === 0 || growth === 100 || (growth > 100 && room === 1);
  }

  levelUpTotals(view: SectionView): LevelUpTotal[] {
    const levelUps = { ...ZERO_GROWTH };

    for (const { part, until } of this.pathTo(view)) {
      for (let index = 0; index <= until && index < part.section.rows.length; index++) {
        const { marks } = this.effectiveRow(this.rowGrowth(part, index), part.section.rows[index], this.slotOf(part, index));
        for (const stat of this.statKeys) {
          levelUps[stat] += Math.min(marks[stat], this.statRoomAt(part, index, stat));
        }
      }
    }

    const usedBoosters = boosterUsage(this.seedMap().sections, view.section);
    const boosterAmounts = boosterStats(usedBoosters);

    return this.statKeys.map((stat) => {
      const booster = boosterAmounts[stat];
      return {
        key: stat,
        label: this.statLabels[stat],
        value: levelUps[stat] + booster,
        levelUps: levelUps[stat],
        boosters: booster,
        abilities: 0,
        title: `Level-up: ${levelUps[stat]}; Stat booster: ${booster}`,
        boosted: booster > 0,
      };
    });
  }

  endStatsOf(view: SectionView, comparator: SeedComparator | null = null): StatTotal[] {
    const rows = comparator ? comparator.rows : view.section.rows;
    const start = this.sectionStart(view);

    if (comparator) {
      const growthOf = (rowIndex: number) => comparator.classId === null
        ? null
        : this.comparatorGrowth(comparator, this.levelOf(view, rowIndex));
      const mount =
        comparator.classId === null
          ? null
          : ridden(this.comparatorMountOf(comparator), this.comparatorMountLevel(comparator));
      const gains = this.gainsOf(view, growthOf, rows, rows.length - 1, start.gains);

      return this.totals(gains, start.floorBoosts, comparator.classId, mount, view.section, this.endLevelOf(view));
    }

    const classId = this.rowClassId(view, rows.length - 1);
    const { mount, level } = this.rowMount(view, rows.length - 1);
    let end = this.progress().get(view.section.id)?.after[rows.length - 1] ?? start;
    if (view.previewExamRowIndex !== undefined) {
      const boost = this.inlineBoostOf(view, view.previewExamRowIndex);
      end = { gains: this.capGains(sumGrowth(end.gains, boost)), floorBoosts: sumGrowth(end.floorBoosts, boost) };
    }

    return this.totals(end.gains, end.floorBoosts, classId, classId === null ? null : ridden(mount, level), view.section, this.endLevelOf(view));
  }

  startLevelOf(view: SectionView): number {
    return view.exam ? view.exam.level : view.firstLevel - 1;
  }

  endLevelOf(view: SectionView): number {
    return this.levelOf(view, view.section.rows.length - 1);
  }

  summaryMappedLevels(view: SectionView): { level: number; view: SectionView }[] {
    const mapped = new Map<number, SectionView>();
    let complete = true;
    for (const { part, until } of this.pathTo(view)) {
      if (!complete) break;
      const slice = (count: number): SectionView => ({
        ...part, section: { ...part.section, rows: part.section.rows.slice(0, count) },
      });
      const first = part.section.rows[0];
      const start = slice(0);
      if (part.exam && until >= 0 && first?.mount && rowSwitchesTo(first) === null) {
        start.previewMountRowIndex = 0;
      }
      mapped.set(this.startLevelOf(part), start);
      for (let index = 0; index <= until; index++) {
        const row = part.section.rows[index];
        if (row?.exam) {
          mapped.set(this.levelOf(part, index) - 1, { ...slice(index), previewExamRowIndex: index });
        }
        if (!row || (!row.predicted && !this.statKeys.some((stat) => row.marks[stat] > 0))) {
          complete = false;
          break;
        }
        mapped.set(this.levelOf(part, index), slice(index + 1));
      }
    }
    return [...mapped].map(([level, mappedView]) => ({ level, view: mappedView }));
  }

  private totals(
    gains: GrowthRates,
    floorBoosts: GrowthRates,
    classId: number | null,
    mount: RiddenMount | null,
    section: SeedSection,
    level: number,
  ): StatTotal[] {
    const base = this.seedMap().startStats;
    const seed = this.sectionViews()[0];
    const seedClassId = seed?.classId ?? null;
    const seedClass = this.classes().find((c) => c.id === seedClassId) ?? null;
    const startingClass = this.startingClass();
    const shownClass =
      classId === null ? seedClass : (this.classes().find((c) => c.id === classId) ?? null);
    const shownMount = mount ?? ridden(classId === null ? seed?.mount ?? null : null, seed?.mountLevel ?? null);
    const unitName = this.unitName();
    const equipment = equippedItems(this.seedMap().loadout?.equipment ?? section.equipment);
    const activeEquipment = this.seedMap().loadout || this.seedMap().skillRanks
      ? equipment.filter((item) => this.equipmentLock(item, shownClass, level) === null) : equipment;
    const weapon = equipmentWeapon(activeEquipment.map((item) => item.Name));
    const bonuses: { name: string; boosts: Partial<Record<StatKey, number>>; weaponBoosts?: StatBoostAbility['weaponBoosts'] }[] = [
      ...activeEquipment.map((item) => ({ name: item.Name, boosts: itemBoosts(item) })),
      ...abilitiesAt(this.equippedAbilitiesOf(this.seedMap().loadout?.abilities ?? section.abilities, section.id), level),
      ...personalBonusesAt(unitName, level),
      { name: 'Blaze', boosts: blazeBonusOf(unitName) },
    ];
    const battalion = this.battalions().find((candidate) => candidate.id === section.battalionId);
    const assignedBattalion = battalion && shownClass && !isMountedClass(shownClass.name) ? battalion : null;

    return this.statKeys.map((stat) => {
      const start = base[stat];
      const classBonus =
        (shownClass?.bonusStats[stat] ?? 0) - (startingClass?.bonusStats[stat] ?? 0);
      const mountBonus = shownMount.bonus[stat] * (shownClass ? CLASS_LEVEL_CONFIGS[shownClass.name]?.mountMultiplier ?? 1 : 1);
      const assigned = mountBonus + (assignedBattalion?.[stat] ?? 0);
      const boostOf = (bonus: (typeof bonuses)[number]) =>
        (bonus.boosts[stat] ?? 0) +
        (weapon ? (bonus.weaponBoosts?.[weapon]?.[stat] ?? 0) : 0);
      const boosting = bonuses.filter((bonus) => boostOf(bonus) !== 0);
      const abilityBonus = boosting.reduce((sum, bonus) => sum + boostOf(bonus), 0);
      const applied = capAssignedModifier(assigned, abilityBonus);
      const extra = applied.assigned + applied.modifier;
      const baseValue = start === null ? null : Math.max(0, Math.min(MAX_BASE_STATS[stat], start - (startingClass?.bonusStats[stat] ?? 0) + gains[stat]));
      const rawClass = baseValue === null ? null : baseValue + (shownClass?.bonusStats[stat] ?? 0);
      const withClass = rawClass === null ? null : Math.max(0, rawClass);
      const value = rawClass === null ? null : Math.max(0, rawClass + extra);

      return {
        value,
        baseValue,
        appliedClassBonus: withClass === null || baseValue === null ? null : withClass - baseValue,
        appliedNonClassBonus: value === null || withClass === null ? null : value - withClass,
        gained: gains[stat] - floorBoosts[stat],
        includesBoosters: (boosterUsage(this.seedMap().sections, section)[stat] ?? 0) > 0,
        classBonus,
        versus: classBonus === 0 ? null : (startingClass?.name ?? null),
        mountBonus,
        mountSource: mountBonus === 0 ? null : shownMount.label,
        battalionSource: assignedBattalion?.[stat] ? assignedBattalion.name : null,
        shownClassBonus: shownClass?.bonusStats[stat] ?? 0,
        assignedBonus: applied.assigned,
        modifierBonus: applied.modifier,
        abilityBonus,
        abilitySources: boosting.map((bonus) => bonus.name),
        capped: assigned + abilityBonus - extra,
        floorBoost: floorBoosts[stat],
      };
    });
  }

  statTotalTitle(total: StatTotal): string {
    const parts = [statBreakdown(total.baseValue ?? 'unknown', total.shownClassBonus, total.assignedBonus, total.modifierBonus,
      total.baseValue !== null && total.baseValue + total.shownClassBonus + total.assignedBonus + total.modifierBonus < 0),
      total.gained === 0 ? 'No gains yet' : `+${total.gained} from ${total.includesBoosters ? 'level ups and stat boosters' : 'level ups'}`];

    if (total.floorBoost > 0) {
      parts.push(`+${total.floorBoost} from class base stats`);
    }

    if (total.classBonus !== 0) {
      const sign = total.classBonus > 0 ? '+' : '−';
      parts.push(
        `${sign}${Math.abs(total.classBonus)} class stat bonus` +
          (total.versus ? ` compared with ${total.versus}` : ''),
      );
    }

    if (total.mountBonus !== 0) {
      parts.push(
        `+${total.mountBonus} mount stat bonus` +
          (total.mountSource ? ` from ${total.mountSource}` : ''),
      );
    }

    if (total.battalionSource) {
      parts.push(`Assigned from ${total.battalionSource}`);
    }

    if (total.abilityBonus !== 0) {
      parts.push(`+${total.abilityBonus} from ${total.abilitySources.join(', ')}`);
    }

    if (total.capped > 0) {
      parts.push(`−${total.capped} over the +${MAX_EXTRA_BONUS} limit on non-class bonuses`);
    }

    return parts.join('; ');
  }

  statHasBonus(total: StatTotal): boolean {
    return hasStatBonus(total.assignedBonus + total.modifierBonus);
  }

  private equippedAbilitiesOf(names: readonly string[], sectionId: number): StatBoostAbility[] {
    const byFamily = new Map<string, StatBoostAbility>();
    const section = this.seedMap().sections.find((candidate) => candidate.id === sectionId);
    const pool = this.seedMap().loadout && section ? this.abilityPool(section) : null;
    const allowed = (name: string) => !!pool?.has(name) && !pool.get(name)!.locked;

    for (const name of names) {
      const ability = this.unitAbilities().find((candidate) => candidate.name === name);

      if (ability && (pool ? allowed(familyOf(ability)) || allowed(ability.name)
        : this.missingClassesFor(ability, sectionId).length === 0
          && (!this.seedMap().skillRanks || this.skillAbilityAvailable(ability.name, Infinity)))) {
        byFamily.delete(familyOf(ability));
        byFamily.set(familyOf(ability), ability);
      }
    }

    return [...byFamily.values()];
  }

  equippedAbilities(view: SectionView): StatBoostAbility[] {
    return abilitiesAt(this.equippedAbilitiesOf(this.abilityNames(view), view.section.id), this.endLevelOf(view));
  }

  onStartStatChange(stat: StatKey, event: Event): void {
    const input = event.target as HTMLInputElement;
    if (this.seedLocked()) {
      input.value = String(this.seedMap().startStats[stat] ?? '');
      return;
    }
    const value = input.value.trim();
    const previous = this.seedMap().startStats[stat];
    this.state.setStartStat(stat, value === '' ? null : Number(value));
    if (this.seedMap().startStats[stat] !== previous) this.invalidateUnappliedSeed();
  }

  focusNextStartField(event: Event): void {
    const field = event.target as HTMLInputElement;
    const fields = Array.from(
      field.closest('.start-stats')?.querySelectorAll<HTMLInputElement>('input') ?? [],
    );
    const next = fields[fields.indexOf(field) + 1];

    event.preventDefault();

    if (next) {
      next.focus();
      next.select();
    } else {
      field.blur();
    }
  }

  canAddLevel(view: SectionView): boolean {
    return this.endLevelOf(view) < MAX_LEVEL;
  }

  canTakeExamAt(view: SectionView, level: number): boolean {
    return this.canTakeExam(view) && level < MAX_LEVEL;
  }

  // --- events ------------------------------------------------------------

  onDropdownKeyboardWillOpen(event: Event): void {
    if (!(event.target instanceof HTMLElement)) return;
    const scroller = event.target.closest<HTMLElement>('main');
    if (!scroller || !matchMedia('(max-width: 720px)').matches) return;

    this.dropdownScroll = { select: event.target, scroller, top: scroller.scrollTop };
  }

  onDropdownKeyboardChange(event: Event): void {
    if (!(event instanceof CustomEvent) || !(event.target instanceof HTMLElement)) return;
    if (event.detail === true) {
      this.keyboardDropdowns.add(event.target);
    } else {
      this.keyboardDropdowns.delete(event.target);
      if (this.keyboardDropdowns.size === 0) {
        this.restoreDropdownPosition(event.target);
      }
    }
    this.keyboardAdjusting.set(this.keyboardDropdowns.size > 0);
  }

  private restoreDropdownPosition(select: EventTarget): void {
    const saved = this.dropdownScroll;
    this.dropdownScroll = null;
    if (!saved || saved.select !== select) return;

    saved.scroller.scrollTo({ top: saved.top, behavior: 'auto' });
  }

  setSetupSource(source: SetupSource): void {
    if (source === this.setupSource()) return;
    if (source === 'saved') {
      this.setupSource.set(source);
      return;
    }
    this.guard({ kind: 'setup-source', source, message: 'Are you sure you want to start a new growth map?' },
      () => this.startSetupSource(source));
  }

  closeManageSaves(returnFocus = false): void {
    const menu = this.manageSaves()?.nativeElement;
    if (!menu?.open) return;
    menu.open = false;
    if (returnFocus) menu.querySelector<HTMLElement>('summary')?.focus();
  }

  @HostListener('document:click', ['$event'])
  onOutsideManageSavesClick(event: MouseEvent): void {
    const menu = this.manageSaves()?.nativeElement;
    if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) this.closeManageSaves();
  }

  private startSetupSource(source: SetupSource): void {
    this.reset();
    this.setupSource.set(source);
    if (source === 'recruited') {
      this.recruitmentBaseline = JSON.stringify(this.state.snapshot());
    }
  }

  selectRecruitmentUnit(id: number | null): void {
    if (id === null || id === this.recruitmentUnitId()) return;
    const unit = this.recruitmentUnits().find((candidate) => candidate.id === id);
    const route = unit && this.recruitmentData.routesWithChapters(unit.name)[0];
    const chapter = route?.chapters[0];
    if (route && chapter) this.requestRecruitment({ unitId: id, routeKey: route.key, chapter: chapter.chapter });
  }

  selectRecruitmentRoute(key: string): void {
    if (key === this.recruitmentRouteKey()) return;
    const unitId = this.recruitmentUnitId();
    const chapter = this.recruitmentRoutes().find((route) => route.key === key)?.chapters[0];
    if (unitId !== null && chapter) this.requestRecruitment({ unitId, routeKey: key, chapter: chapter.chapter });
  }

  selectRecruitmentChapter(chapter: number): void {
    const unitId = this.recruitmentUnitId();
    const routeKey = this.recruitmentRouteKey();
    if (chapter === this.recruitmentChapterNumber() || unitId === null || routeKey === null) return;
    if (this.recruitmentRoute()?.chapters.some((entry) => entry.chapter === chapter)) {
      this.requestRecruitment({ unitId, routeKey, chapter });
    }
  }

  onRecruitmentRouteChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const key = select.value;
    select.value = this.recruitmentRouteKey() ?? '';
    this.selectRecruitmentRoute(key);
  }

  onRecruitmentChapterChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const chapter = Number(select.value);
    select.value = String(this.recruitmentChapterNumber() ?? '');
    this.selectRecruitmentChapter(chapter);
  }

  private requestRecruitment(selection: RecruitmentSelection): void {
    if (this.setupSource() !== 'recruited') return;
    if (this.changeCount() > 0 && JSON.stringify(this.state.snapshot()) !== this.recruitmentBaseline) {
      this.guard({ kind: 'recruitment', recruitment: selection, message: 'Are you sure you want to start a new growth map?' },
        () => this.startRecruitment(selection));
      return;
    }
    this.startRecruitment(selection);
  }

  private startRecruitment(selection: RecruitmentSelection): void {
    const unit = this.recruitmentUnits().find((candidate) => candidate.id === selection.unitId);
    const chapter = unit && this.recruitmentData.routesWithChapters(unit.name)
      .find((route) => route.key === selection.routeKey)?.chapters.find((entry) => entry.chapter === selection.chapter);
    if (!unit || !chapter) {
      this.recruitmentNotice.set('Select a character, route, and chapter with recruitment data.');
      return;
    }
    const unitClass = this.classes().find((candidate) => candidate.name === chapter.className);
    if (!unitClass || !this.api.canUseClass(unit, unitClass) || chapter.level < MIN_LEVEL || chapter.level >= MAX_LEVEL) {
      this.recruitmentNotice.set(`Cannot apply the recruitment class or level for ${unit.name} in this chapter.`);
      return;
    }
    this.reset();
    this.setupSource.set('recruited');
    this.recruitmentUnitId.set(selection.unitId);
    this.recruitmentRouteKey.set(selection.routeKey);
    this.recruitmentChapterNumber.set(selection.chapter);
    this.applyRecruitment(unit, chapter, unitClass);
  }

  private applyRecruitment(unit: Unit, chapter: RecruitmentChapter, unitClass: UnitClass): void {
    const skillRanks: SkillRanks = {};
    for (const skill of SKILL_KEYS) {
      const rank = SKILL_RANKS.find((candidate) => candidate === chapter.skillRanks[skill]);
      if (rank) skillRanks[skill] = rank;
    }
    const inventory: string[] = [];
    const spells: string[] = [];
    for (const group of chapter.inventory.filter((entry) => entry.label === 'Weapons' || entry.label === 'Items')) {
      for (const entry of group.entries) {
        const item = ITEMS.find((candidate) => candidate.Name.toLowerCase() === entry.name.toLowerCase());
        if (item && isUniversalSpell(item)) {
          if (!spells.includes(item.Name)) spells.push(item.Name);
          continue;
        }
        if (!item || inventory.includes(item.Name) || inventory.length >= MAX_INVENTORY_ITEMS) continue;
        inventory.push(item.Name);
      }
    }
    const equipment: string[] = [];
    const slots = new Set<EquipmentSlot>();
    for (const name of inventory) {
      const item = ITEMS.find((candidate) => candidate.Name === name)!;
      const slot = equipmentSlot(item);
      if (!slots.has(slot) && canEquipItem(item, unitClass, skillRanks)) {
        slots.add(slot);
        equipment.push(name);
      }
    }
    const abilities = chapter.equippedAbilities.map((ability) => ability.name);
    const arts = chapter.inventory.find((group) => group.label === 'Combat Arts')?.entries.map((entry) => entry.name) ?? [];
    this.state.setRecruitmentStart({
      unitId: unit.id,
      classId: unitClass.id,
      level: chapter.level,
      stats: chapter.stats,
      skillRanks,
      loadout: {
        equipment,
        inventory,
        ...(spells.length ? { spells } : {}),
        abilities: abilities.slice(0, MAX_EQUIPPED_ABILITIES),
        combatArts: arts.slice(0, combatArtLimit(unitClass)),
      },
    });
    this.loadMounts(unitClass.id);
    const signature = SIGNATURE_MOUNTS[unit.name];
    const mount = signature && this.allMounts().find((candidate) =>
      candidate.name === signature.mount && candidate.type === this.api.mountTypeOfClass(unitClass.name));
    if (mount && signature) {
      const sectionId = this.seedMap().sections[0].id;
      this.state.setMount(sectionId, mount.id);
      this.state.setMountLevel(sectionId, signature.bondLevel);
    }
    this.recruitmentNotice.set('');
    this.recruitmentBaseline = JSON.stringify(this.state.snapshot());
  }

  onUnitChange(id: number | null): void {
    const current = this.seedMap().unitId;
    if (id === current) return;
    if (current !== null) {
      this.guard({ kind: 'unit', unitId: id, message: 'Changing characters starts a new growth map. Save first to keep the current map. Continue?' },
        () => this.startManualUnit(id));
      return;
    }
    this.applyManualUnit(id);
  }

  private startManualUnit(id: number | null): void {
    this.reset();
    this.applyManualUnit(id);
  }

  private applyManualUnit(id: number | null): void {
    this.state.setUnit(id);

    const unit = this.allUnits().find((candidate) => candidate.id === id);
    const base = unit ? baseStatsOf(unit.name) : null;

    if (base && this.seedMap().statsLevel === MIN_LEVEL) {
      this.state.setStartStats(base);
    }
  }

  onClassChange(view: SectionView, classId: number | null): void {
    if (this.hasFoundSeed()) return;
    this.state.setClass(view.section.id, classId);
    this.loadMounts(classId);
  }

  onMountChange(view: SectionView, id: number | null): void {
    if (this.hasFoundSeed()) return;
    if (view.section.mountId === id) return;
    if (this.experimental) this.seedFinder.mountChanged();
    this.state.setMount(view.section.id, id);
  }

  onMountLevelChange(view: SectionView, value: string): void {
    if (this.hasFoundSeed()) return;
    const level = Number(value);
    if (view.section.mountLevel === level) return;
    if (this.experimental) this.seedFinder.mountChanged();
    this.state.setMountLevel(view.section.id, level);
  }

  onRowMountChange(view: SectionView, rowIndex: number, mountId: number | null): void {
    const mount = this.mountsForClass(this.rowClassId(view, rowIndex)).find((candidate) => candidate.id === mountId);
    if (mount) {
      const level = bondLevelOf(mount, this.rowMount(view, rowIndex).level)?.level ?? DEFAULT_MOUNT_BOND_LEVEL;
      const row = view.section.rows[rowIndex];
      if (row.mount?.mountId === mount.id && row.mount.mountLevel === level) return;
      if (this.experimental) this.seedFinder.mountChanged();
      this.state.setRowMount(view.section.id, row.id, mount.id, level);
    }
  }

  onRowMountLevelChange(view: SectionView, rowIndex: number, value: string): void {
    const { mount } = this.rowMount(view, rowIndex);
    const level = Number(value);
    if (mount && mount.bondLevels.some((bond) => bond.level === level)) {
      const row = view.section.rows[rowIndex];
      if (row.mount?.mountId === mount.id && row.mount.mountLevel === level) return;
      if (this.experimental) this.seedFinder.mountChanged();
      this.state.setRowMount(view.section.id, row.id, mount.id, level);
    }
  }

  clearRowMount(view: SectionView, rowIndex: number): void {
    if (!view.section.rows[rowIndex].mount) return;
    if (this.experimental) this.seedFinder.mountChanged();
    this.state.clearRowMount(view.section.id, view.section.rows[rowIndex].id);
  }

  onStatsLevelChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (this.seedLocked()) {
      input.value = String(this.seedMap().statsLevel);
      return;
    }

    const previous = this.seedMap().statsLevel;
    this.state.setStatsLevel(input.value === '' ? null : Number(input.value));
    if (this.seedMap().statsLevel !== previous) this.invalidateUnappliedSeed();
    input.value = String(this.seedMap().statsLevel);
  }

  onComparatorClassChange(
    view: SectionView,
    comparator: SeedComparator,
    classId: number | null,
  ): void {
    this.state.setComparatorClass(view.section.id, comparator.id, classId);
    this.loadMounts(classId);
  }

  onComparatorMountChange(
    view: SectionView,
    comparator: SeedComparator,
    id: number | null,
  ): void {
    this.state.setComparatorMount(view.section.id, comparator.id, id);
  }

  onComparatorMountLevelChange(
    view: SectionView,
    comparator: SeedComparator,
    value: string,
  ): void {
    this.state.setComparatorMountLevel(view.section.id, comparator.id, Number(value));
  }

  toggleStat(view: SectionView, row: SeedRow, stat: StatKey): void {
    this.state.toggleStat(view.section.id, row.id, stat);
  }

  toggleComparatorStat(
    view: SectionView,
    comparator: SeedComparator,
    row: SeedRow,
    stat: StatKey,
  ): void {
    this.state.toggleComparatorStat(view.section.id, comparator.id, row.id, stat);
  }

  addLevel(view: SectionView): void {
    if (this.canAddLevel(view)) {
      this.state.addLevel(view.section.id);
      this.pushLevels(view.section.id, this.lastRowId(view.section.id));
    }
  }

  readonly levelEntry = signal<{
    sectionId: number;
    title: string;
    version: number;
    rows: LevelEntryRow[];
    targets: { sectionId: number; rowId: number }[][];
  } | null>(null);
  readonly levelEntryError = signal<string | null>(null);

  openLevelEntry(view: SectionView | null): void {
    if (!view || !this.canAddLevel(view)) return;
    const lastIndex = view.section.rows.length - 1;
    const classId = this.rowClassId(view, lastIndex);
    const { mount, level: bondLevel } = this.rowMount(view, lastIndex);
    const first = this.endLevelOf(view) + 1;
    const targets: { sectionId: number; rowId: number }[][] = [];
    const rows = Array.from({ length: MAX_LEVEL - first + 1 }, (_, index): LevelEntryRow => {
      const level = first + index;
      const growth = classId === null ? null : this.combine(this.seedMap().unitId, classId, mount, bondLevel, level);
      const slot = this.slotOf(view, view.section.rows.length + index);
      const key = this.rollGrowthKey(slot, growth);
      const owner = this.rowOwners().owners.get(key);
      const marks = { ...(owner?.view.section.rows[owner.rowIndex].marks ?? ZERO_GROWTH) };
      const effective = this.effectiveRow(growth, { id: -1, marks }, slot);
      targets.push(this.rowOwners().sharers.get(key) ?? []);
      return {
        level, className: this.className(classId), growth, marks, auto: effective.auto,
        sharedWith: owner ? `${owner.view.title} Lv ${this.levelOf(owner.view, owner.rowIndex)}` : null,
      };
    });
    this.levelEntryError.set(null);
    this.levelEntry.set({ sectionId: view.section.id, title: view.title, version: this.changeCount(), rows, targets });
  }

  onLevelsConfirmed(marks: GrowthRates[]): void {
    const entry = this.levelEntry();
    if (!entry) return;
    if (entry.version !== this.changeCount()) {
      this.levelEntryError.set('The timeline changed while this dialog was open. Cancel and reopen Add levels.');
      return;
    }
    if (!marks.length || marks.length > entry.rows.length || marks.some((row) => this.statKeys.some((stat) => row[stat] !== 0 && row[stat] !== 1))) {
      this.levelEntryError.set('Choose a valid number of levels and mark each gained stat as 0 or 1.');
      return;
    }
    const shared: SeedMarkUpdate[] = marks.flatMap((marks, index) =>
      entry.targets[index].map((target) => ({ ...target, marks })),
    );
    this.invalidateUnappliedSeed();
    this.state.addLevels(entry.sectionId, marks, shared);
    this.levelEntry.set(null);
    this.pushLevels(entry.sectionId, null);
  }

  removeLevel(view: SectionView, row: SeedRow): void {
    this.invalidateUnappliedSeed();
    this.state.removeLevel(view.section.id, row.id);
  }

  addComparator(view: SectionView): void {
    this.state.addComparator(view.section.id);
  }

  removeComparator(view: SectionView, comparator: SeedComparator): void {
    this.state.removeComparator(view.section.id, comparator.id);
  }

  removeSection(view: SectionView): void {
    this.state.removeSection(view.section.id);
  }

  // --- exams -------------------------------------------------------------

  readonly examLevelSectionId = signal<number | null>(null);
  readonly examLevelError = signal<string | null>(null);
  readonly examLevelView = computed(() => this.sectionViews().find((view) => view.section.id === this.examLevelSectionId()) ?? null);
  readonly examLevelMinimum = computed(() => {
    const view = this.examLevelView();
    return view ? this.pathTo(view).find(({ until }) => until >= 0)?.part.firstLevel ?? null : null;
  });

  openAppendExam(view: SectionView | null): void {
    if (view && this.canAppendExam(view)) {
      if (this.hasFoundSeed() || this.endLevelOf(view) >= MAX_LEVEL) {
        this.examLevelError.set(null);
        this.examLevelSectionId.set(view.section.id);
      } else {
        this.openExam(view, view.section.rows.length, true);
      }
    }
  }

  selectExamLevel(level: number): void {
    const view = this.examLevelView();
    const part = view && this.pathTo(view).find(({ part, until }) =>
      level >= part.firstLevel && level <= this.levelOf(part, until));
    if (!part || !Number.isInteger(level) || !this.canTakeExam(part.part)) {
      this.examLevelError.set('That level is no longer available. Cancel and choose a timeline again.');
      return;
    }
    this.examLevelSectionId.set(null);
    this.openBranchAt(part.part, level - part.part.firstLevel, view.section.id);
  }

  openExamAt(view: SectionView, rowIndex: number): void {
    if (!this.canTakeExamAtRow(view, rowIndex)) {
      return;
    }

    if (this.hasExamAt(view, rowIndex)) {
      this.openBranchAt(view, rowIndex);
    } else {
      this.openExam(view, rowIndex, false);
    }
  }

  readonly createdBranchId = signal<number | null>(null);
  readonly timelineResetVersion = signal(0);

  openBranchAt(view: SectionView, rowIndex: number, branchSourceId?: number): void {
    if (!this.canTakeExam(view)) {
      return;
    }

    const row = this.rowBefore(view, rowIndex);
    const from = this.positionAfter(view, row?.id ?? null);
    const taken = this.branchClassIds(view, row?.id ?? null);

    this.examDialog.set({
      title: `Branch for Lv ${from.level + 1} Growth`,
      context: '',
      classGroups: this.examClassGroups(view, from.level + 1, taken),
      floorSuggestions: this.floorSuggestionsAt(view, rowIndex),
      reclassGroups: this.reclassOptions(view, rowIndex, taken),
      initial: null,
      initialMode: 'exam',
      canSwitchMode: true,
      strBounds: this.strBoundsAt(from.slot + 1, null),
      predictExam: this.examPredictor(from.slot + 1),
      level: from.level + 1,
      parentId: view.section.id,
      afterRowId: row?.id ?? null,
      sectionId: null,
      reclassRowId: null,
      inline: false,
      branch: true,
      branchSourceId,
    });
  }

  private branchClassIds(view: SectionView, afterRowId: number | null): Set<number> {
    return new Set(
      this.seedMap()
        .sections.filter(
          (section) => section.exam?.parentId === view.section.id && section.exam.afterRowId === afterRowId,
        )
        .map((section) => section.exam!.classId)
        .filter((classId) => classId !== null),
    );
  }

  // --- shared rolls --------------------------------------------------------

  private growthKey(view: SectionView, rowIndex: number): string {
    return this.rollGrowthKey(this.slotOf(view, rowIndex), this.rowGrowth(view, rowIndex));
  }

  private rollGrowthKey(slot: number, growth: GrowthRates | null): string {
    return `${slot}|${growth === null ? 'none' : this.statKeys.map((stat) => growth[stat]).join(',')}`;
  }

  private readonly rowOwners = computed(() => {
    const owners = new Map<string, { view: SectionView; rowIndex: number }>();
    const sharers = new Map<string, { sectionId: number; rowId: number }[]>();
    const priority = (row: SeedRow) => row.predicted ? 0 : this.statKeys.some((stat) => row.marks[stat] > 0) ? 2 : 1;

    for (const view of this.sectionViews()) {
      view.section.rows.forEach((row, rowIndex) => {
        const key = this.growthKey(view, rowIndex);
        const owner = owners.get(key);

        const ownerRow = owner?.view.section.rows[owner.rowIndex];
        if (!ownerRow || priority(row) > priority(ownerRow)) {
          owners.set(key, { view, rowIndex });
        }

        sharers.set(key, [...(sharers.get(key) ?? []), { sectionId: view.section.id, rowId: row.id }]);
      });
    }

    return { owners, sharers };
  });

  rowOwner(view: SectionView, rowIndex: number): { view: SectionView; rowIndex: number } {
    return this.rowOwners().owners.get(this.growthKey(view, rowIndex)) ?? { view, rowIndex };
  }

  setSharedMark(view: SectionView, rowIndex: number, stat: StatKey, risen: boolean | number): void {
    if (this.seedLocked()) return;
    const targets = this.rowOwners().sharers.get(this.growthKey(view, rowIndex)) ?? [
      { sectionId: view.section.id, rowId: view.section.rows[rowIndex].id },
    ];
    const value = typeof risen === 'number' ? risen : risen ? 1 : 0;
    if (targets.some(({ sectionId, rowId }) => this.seedMap().sections
      .find((section) => section.id === sectionId)?.rows.find((row) => row.id === rowId)?.marks[stat] !== value)) {
      this.invalidateUnappliedSeed();
    }
    this.state.setMarks(targets, stat, value);
  }

  private openExam(view: SectionView, rowIndex: number, inline: boolean): void {
    const row = this.rowBefore(view, rowIndex);
    const from = this.positionAfter(view, row?.id ?? null);

    this.examDialog.set({
      title: 'Exam or reclass',
      context: inline ? describeInlineExam(view.title, from.level + 1) : describeExam(view.title, from),
      classGroups: this.examClassGroups(view, from.level + 1),
      floorSuggestions: [],
      reclassGroups: this.reclassOptions(view, rowIndex),
      initial: null,
      initialMode: 'exam',
      canSwitchMode: true,
      strBounds: this.strBoundsAt(from.slot + 1, null),
      predictExam: this.examPredictor(from.slot + 1),
      level: from.level + 1,
      parentId: view.section.id,
      afterRowId: row?.id ?? null,
      sectionId: null,
      reclassRowId: view.section.rows[rowIndex]?.id ?? null,
      inline,
    });
  }

  editExam(view: SectionView): void {
    const exam = view.section.exam;
    const parent = this.sectionViews().find((candidate) => candidate.section.id === exam?.parentId);

    if (!exam || !parent || !view.exam) {
      return;
    }

    this.examDialog.set({
      title: `Edit ${view.title}`,
      context: describeExam(parent.title, view.exam),
      classGroups: this.examClassGroups(parent, view.exam.level + 1, new Set(), exam.classId),
      floorSuggestions: [],
      reclassGroups: [],
      initial: { classId: exam.classId, chance: exam.chance, passed: exam.passed, keepClass: exam.keepClass },
      initialMode: 'exam',
      canSwitchMode: false,
      strBounds: this.strBoundsAt(view.exam.slot, view.section.id),
      predictExam: this.examPredictor(view.exam.slot),
      level: view.exam.level + 1,
      parentId: parent.section.id,
      afterRowId: exam.afterRowId,
      sectionId: view.section.id,
      reclassRowId: null,
      inline: false,
    });
  }

  onExamConfirmed(draft: ExamDraft): void {
    const dialog = this.examDialog();

    if (!dialog) {
      return;
    }

    this.examDialog.set(null);
    this.loadMounts(draft.classId);

    if (dialog.sheetClassAction) {
      const view = this.sectionViews().find((entry) => entry.section.id === dialog.sheetClassAction!.sectionId);
      if (!view || !this.applySheetClass(view, dialog.sheetClassAction.level, draft)) {
        this.status.set('The exam could not be applied to this timeline. Check for an existing exam or reclass at that level.');
      }
      return;
    }

    if (dialog.branch) {
      const branchId = dialog.branchSourceId === undefined
        ? this.state.addBranch(dialog.parentId, dialog.afterRowId, draft)
        : this.state.forkClassChange(dialog.branchSourceId, dialog.parentId, dialog.afterRowId, draft, true, this.seedLocked());
      if (branchId === null) {
        this.status.set('The branch could not be created. Choose a level on the current timeline and try again.');
        return;
      }
      if (dialog.branchSourceId !== undefined) {
        this.timelineFocusId.set(branchId);
        this.pushLevels(branchId, null);
      }
      this.createdBranchId.set(branchId);
      return;
    }

    if (draft.reclass) {
      if (dialog.reclassRowId === null) {
        this.state.addReclassLevel(dialog.parentId, draft.classId);
        this.pushLevels(dialog.parentId, this.lastRowId(dialog.parentId));
      } else {
        this.state.setReclass(dialog.parentId, dialog.reclassRowId, draft.classId);
      }
      return;
    }

    if (dialog.sectionId !== null) {
      this.state.updateExam(dialog.sectionId, draft);
      return;
    }

    if (dialog.inline) {
      this.state.addExamLevel(dialog.parentId, {
        classId: draft.classId,
        chance: draft.chance,
        passed: draft.passed,
        ...(draft.passed && draft.keepClass ? { keepClass: true } : {}),
      });
      this.pushLevels(dialog.parentId, this.lastRowId(dialog.parentId));
      return;
    }

    const id = this.state.addExam(dialog.parentId, dialog.afterRowId, draft);
    this.createdBranchId.set(id);
  }

  closeExam(): void {
    this.examDialog.set(null);
  }

  private positionAfter(view: SectionView, rowId: number | null): RowPosition {
    const index = view.section.rows.findIndex((row) => row.id === rowId);

    if (rowId === null || index < 0) {
      return { slot: view.firstSlot - 1, level: view.firstLevel - 1 };
    }

    return { slot: levelSlot(view.firstSlot, view.section.rows, index), level: view.firstLevel + index };
  }

  private examClassGroups(
    view: SectionView,
    level: number,
    taken: ReadonlySet<number> = new Set(),
    keepId: number | null = null,
  ): SelectItemGroup[] {
    const owned = new Set(this.availableClasses(view).map((unitClass) => unitClass.id));

    return this.groupClasses(
      this.visibleClasses()
        .filter((c) => c.id === keepId || (!owned.has(c.id) && !taken.has(c.id) && this.examClassUnlocked(c, level))),
    );
  }

  private examClassUnlocked(unitClass: UnitClass, level: number): boolean {
    const unlock = this.experimental
      ? examUnlockLevel(unitClass, this.unitName(), this.deterministic.settings().part3Level) : classUnlockLevel(unitClass);
    return unlock !== null && unlock <= level;
  }

  floorSuggestionsAt(view: SectionView, rowIndex: number): FloorSuggestion[] {
    if (!this.betaView() || !this.canTakeExamAtRow(view, rowIndex)) return [];
    const row = view.section.rows[rowIndex];
    if (!row) return [];
    const progress = this.progress().get(view.section.id);
    const gains = (rowIndex > 0 ? progress?.after[rowIndex - 1] : progress?.start)?.gains;
    if (!gains) return [];
    const taken = this.branchClassIds(view, this.rowBefore(view, rowIndex)?.id ?? null);
    const ids = new Set(this.examClassGroups(view, this.levelOf(view, rowIndex), taken)
      .flatMap((group) => group.items.map((item) => item.id)));
    return this.visibleClasses().filter((unitClass) => ids.has(unitClass.id)).flatMap((unitClass) => {
      const boosts = this.floorBoost(unitClass.id, gains);
      return this.statKeys.some((stat) => boosts[stat] > 0) ? [{ id: unitClass.id, name: unitClass.name, boosts }] : [];
    });
  }

  reclassOptions(view: SectionView, rowIndex: number, taken: ReadonlySet<number> = new Set()): SelectItemGroup[] {
    const leaving = this.rowClassId(view, rowIndex - 1);
    const level = this.levelOf(view, rowIndex);
    const keepId = view.section.rows[rowIndex]?.reclassTo ?? null;

    return this.groupClasses(
      this.spoilers
        .filter(this.availableClasses(view))
        .filter((c) => c.id === keepId || (c.id !== leaving && !taken.has(c.id) && classUnlockLevel(c) <= level)),
    );
  }

  onReclassChange(view: SectionView, row: SeedRow, classId: number | null): void {
    if (classId !== null) {
      this.state.setReclass(view.section.id, row.id, classId);
      this.loadMounts(classId);
    }
  }

  removeReclass(view: SectionView, row: SeedRow): void {
    this.state.setReclass(view.section.id, row.id, null);
  }

  inlineExamOptions(view: SectionView, row: SeedRow): SelectItemGroup[] {
    return this.examClassGroups(view, this.levelOf(view, view.section.rows.indexOf(row)), new Set(), row.exam?.classId ?? null);
  }

  focusRank(groups: readonly SelectItemGroup[], level: number): string | null {
    return snapRank(level, groups);
  }

  private updateInlineExam(view: SectionView, row: SeedRow, change: Partial<InlineExam>): void {
    if (row.exam) {
      this.state.setInlineExam(view.section.id, row.id, { ...row.exam, ...change });
    }
  }

  onInlineExamClass(view: SectionView, row: SeedRow, classId: number | null): void {
    if (classId !== null) {
      const unitClass = this.classes().find((candidate) => candidate.id === classId);
      this.updateInlineExam(view, row, unitClass && isGuaranteedExamClass(unitClass)
        ? { classId, chance: 100, passed: true } : { classId });
      this.loadMounts(classId);
    }
  }

  onInlineExamChance(view: SectionView, row: SeedRow, event: Event): void {
    const input = event.target as HTMLInputElement;
    const unitClass = this.classes().find((candidate) => candidate.id === row.exam?.classId);
    if (unitClass && isGuaranteedExamClass(unitClass)) {
      input.value = '100';
      this.updateInlineExam(view, row, { chance: 100, passed: true });
      return;
    }
    const chance = Number(input.value);

    if (input.value.trim() !== '' && Number.isInteger(chance) && chance >= 0 && chance <= 100) {
      const predicted = this.examPredictor(this.slotOf(view, view.section.rows.indexOf(row)) - 1)?.(chance);
      this.updateInlineExam(view, row, predicted
        ? { chance, passed: predicted.passed, keepClass: predicted.passed ? row.exam?.keepClass : undefined }
        : { chance });
    } else {
      input.value = String(row.exam?.chance ?? '');
    }
  }

  onInlineExamPassed(view: SectionView, row: SeedRow, passed: boolean): void {
    const unitClass = this.classes().find((candidate) => candidate.id === row.exam?.classId);
    if (unitClass && isGuaranteedExamClass(unitClass)) {
      this.updateInlineExam(view, row, { chance: 100, passed: true });
      return;
    }
    this.updateInlineExam(view, row, { passed, keepClass: passed ? row.exam?.keepClass : undefined });
  }

  onInlineExamSwitch(view: SectionView, row: SeedRow, switchClass: boolean): void {
    this.updateInlineExam(view, row, { keepClass: switchClass ? undefined : true });
  }

  removeInlineExam(view: SectionView, row: SeedRow): void {
    this.state.setInlineExam(view.section.id, row.id, null);
  }

  private groupClasses(classes: UnitClass[]): SelectItemGroup[] {
    return CLASS_RANK_ORDER.map((rank: ClassRank) => ({
      label: rank,
      items: classes.filter((unitClass) => unitClass.rank === rank),
    })).filter((group) => group.items.length > 0);
  }

  // --- projection ---------------------------------------------------------

  readonly projection = signal<{
    usedBoosters: BoosterCounts;
    boosterHistory: { level: number; counts: BoosterCounts }[];
    unit: Unit;
    start: RecruitmentChapter;
    history: { start: RecruitmentChapter; steps: PlanStep[] };
    actuals: ProjectionActual[];
    abilities: StatBoostAbility[];
    availableClasses: readonly UnitClass[];
    equipment: readonly string[];
    battalion: Battalion | null;
    weapon: WeaponKey | null;
  } | null>(null);

  canProject(view: SectionView): boolean {
    const stats = this.seedMap().startStats;

    return this.isComplete(view) && this.statKeys.every((stat) => stats[stat] !== null);
  }

  private readonly projectionStorage = inject(ProjectionSaveStorageService);
  private readonly router = inject(Router);

  projectionHint(view: SectionView): string {
    if (!this.isComplete(view)) {
      return 'Pick a unit and class first';
    }

    if (!this.canProject(view)) {
      return 'Enter every starting stat first';
    }

    const comparison = `Project ${view.title}'s stats from Lv ${this.seedMap().statsLevel}, comparing every mapped level`;
    return this.endLevelOf(view) < MAX_LEVEL
      ? `${comparison}, and plan reclasses after Lv ${this.endLevelOf(view)}`
      : `Open ${view.title}'s completed build in Projected Stats`;
  }

  openProjection(view: SectionView): void {
    const found = this.api.unitById(this.seedMap().unitId);
    const unit = found && this.api.withGrowthBonus(found);
    const unitClass = this.classes().find((c) => c.id === this.rowClassId(view, view.section.rows.length - 1));

    if (!unit || !unitClass || !this.canProject(view)) {
      return;
    }

    const gains = (this.progress().get(view.section.id)?.after.at(-1) ?? this.sectionStart(view)).gains;
    const startingBonus = this.startingClass()?.bonusStats;
    const base = this.seedMap().startStats;
    const own = (gained: GrowthRates) => {
      const stats = { ...ZERO_GROWTH };

      for (const stat of this.statKeys) {
        stats[stat] = Math.max(0, Math.min(MAX_BASE_STATS[stat], (base[stat] ?? 0) - (startingBonus?.[stat] ?? 0) + gained[stat]));
      }

      return stats;
    };
    const chapterAt = (level: number, className: string, stats: GrowthRates): RecruitmentChapter => ({
      chapter: 0,
      level,
      className,
      skillRanks: {},
      stats,
      inventory: [],
      equippedAbilities: [],
    });
    const startLevel = this.seedMap().statsLevel;
    const firstClass = this.classes().find((c) => c.id === this.sectionViews()[0]?.classId);
    const steps: PlanStep[] = [];
    const actuals: ProjectionActual[] = [];
    const boosterHistory: { level: number; counts: BoosterCounts }[] = [];

    for (const { part, until } of this.pathTo(view)) {
      for (const use of part.section.boosters ?? []) {
        const index = use.rowId === null ? -1 : part.section.rows.findIndex((row) => row.id === use.rowId);
        if (index <= until && (part.section.exam !== null || use.rowId !== null)) {
          boosterHistory.push({
            level: index < 0 ? this.startLevelOf(part) : this.levelOf(part, index),
            counts: use.counts,
          });
        }
      }
      const after = this.progress().get(part.section.id)?.after ?? [];

      for (let index = 0; index <= until; index++) {
        const level = this.levelOf(part, index);
        const rowClass = this.classes().find((c) => c.id === this.rowClassId(part, index));
        const { mount, level: bondLevel } = this.rowMount(part, index);

        if (rowClass) {
          steps.push({ fromLevel: level - 1, unitClass: rowClass, mount, bondLevel });
        }

        if (after[index]) {
          actuals.push({ level, stats: own(after[index].gains), inGame: false });
        }
      }
    }

    const projected = {
      usedBoosters: boosterUsage(this.seedMap().sections, view.section),
      boosterHistory: boosterHistory.filter((entry) => entry.level > startLevel),
      unit,
      start: chapterAt(this.endLevelOf(view), unitClass.name, own(gains)),
      history: { start: chapterAt(startLevel, firstClass?.name ?? unitClass.name,
        own(sumGrowth(
          boosterStats(this.sectionViews()[0]?.section.boosters?.find((use) => use.rowId === null)?.counts ?? {}),
          ...boosterHistory.filter((entry) => entry.level <= startLevel).map((entry) => boosterStats(entry.counts)),
        ))), steps },
      actuals,
      abilities: this.equippedAbilities(view),
      availableClasses: this.availableClasses(view),
      equipment: this.activeEquipment(view).map((item) => item.Name),
      battalion: this.battalionOf(view),
      weapon: equipmentWeapon(this.activeEquipment(view).map((item) => item.Name)),
    };
    if (this.endLevelOf(view) === MAX_LEVEL) {
      const start: ProjectionStart = {
        transactionId: this.projectionStorage.transactionIdForTransfer(),
        source: 'manual',
        unit: projected.unit,
        name: `${projected.unit.name} · ${view.title}`,
        level: projected.history.start.level,
        className: projected.history.start.className,
        stats: { ...projected.history.start.stats },
        chapters: [],
        routeKey: null,
        chapterNumber: null,
        baseStats: false,
        inGameStats: false,
        boosters: sumBoosters(...boosterHistory.map((entry) => entry.counts)),
        actual: projected.actuals.at(-1) ?? null,
        actuals: projected.actuals,
        abilities: projected.abilities,
        equipment: projected.equipment,
        battalion: projected.battalion,
        weapon: projected.weapon,
        plan: projected.history.steps.map((step, index) => ({
          id: index + 1,
          classId: step.unitClass.id,
          fromLevel: step.fromLevel,
          mountId: step.mount?.id ?? null,
          bondLevel: step.bondLevel,
        })),
        steps: projected.history.steps,
        options: { ...DEFAULT_PROJECTION_OPTIONS, level: MAX_LEVEL },
      };
      this.projectionStorage.transfer(start);
      this.projection.set(null);
      const navigationFailed = () => {
        this.projectionStorage.pendingTransfers.update((transfers) =>
          transfers.filter((transfer) => transfer.transactionId !== start.transactionId),
        );
        this.status.set('Could not open Projected Stats. Try again.');
      };
      void this.router.navigate(['/projected-stats']).then((navigated) => {
        if (!navigated) navigationFailed();
      }).catch((error: unknown) => {
        console.error('Could not open Projected Stats.', error);
        navigationFailed();
      });
    } else {
      this.projection.set(projected);
    }
  }

  private pathTo(view: SectionView): { part: SectionView; until: number }[] {
    const views = this.sectionViews();
    const path: { part: SectionView; until: number }[] = [{ part: view, until: view.section.rows.length - 1 }];
    let exam = view.section.exam;

    while (exam) {
      const parent = views.find((candidate) => candidate.section.id === exam!.parentId);

      if (!parent) {
        break;
      }

      path.unshift({ part: parent, until: parent.section.rows.findIndex((row) => row.id === exam!.afterRowId) });
      exam = parent.section.exam;
    }

    return path;
  }

  // --- stat optimizer ------------------------------------------------------

  readonly optimizing = signal(false);

  /** Why Optimize Stats is unavailable, or null when it can open. */
  readonly optimizerProblem = computed<string | null>(() => {
    const view = this.focusedTimeline();
    if (this.seedMap().unitId === null) return 'Pick a unit first';
    if (!view || view.classId === null) return 'Pick a starting class first';
    if (this.statKeys.some((stat) => this.seedMap().startStats[stat] === null)) return 'Enter every starting stat first';
    if (this.needsSeedCheck()) return 'Confirm the found seed with Check Seed first';
    if (this.deterministic.settings().seed === null) return 'Record level-ups until the seed is found first';
    return view.section.rows.some((row) => row.predicted) ? null : `This timeline is already recorded to Lv ${MAX_LEVEL}`;
  });

  optimizerContext(): OptimizerContext | null {
    const found = this.api.unitById(this.seedMap().unitId);
    if (!found) return null;
    const visible = new Set(this.visibleClasses().map((unitClass) => unitClass.id));
    return {
      unit: this.api.withGrowthBonus(found),
      unitName: found.name,
      usableClasses: this.usableClasses(),
      isVisibleClass: (unitClass) => visible.has(unitClass.id),
      mounts: this.allMounts(),
      isVisibleMount: (mount) => !this.spoilers.isSpoiler(mount),
      mountTypeOf: (name) => this.api.mountTypeOfClass(name),
      startingBonus: toGrowth(this.startingClass()?.bonusStats),
      startingClassIds: [...this.state.alwaysAvailableClassIds, ...this.seedMap().availableClassIds],
    };
  }

  /**
   * Saves an optimized plan as a new plan, then asks to open it. The open map and its save are left as they are.
   * Returns a message when nothing was saved.
   */
  saveOptimizedPlan(source: SeedMap, name: string, build: (snapshot: SeedMapSnapshot) => SeedMapSnapshot): string | null {
    if (this.seedMap() !== source) return 'The timeline changed since this search. Run it again.';
    let seed: SeedSave['seed'];
    try {
      const dto = this.serializer.toDto(build(this.state.snapshot()));
      seed = migrateSave(JSON.parse(JSON.stringify({ version: CURRENT_SAVE_VERSION, seed: dto }))).seed;
    } catch (error) {
      return `The plan could not be saved: ${error instanceof Error ? error.message : 'unknown error'}`;
    }
    const save = this.storage.create(name, seed);
    const stored = !this.storage.writeFailed;
    this.optimizing.set(false);
    this.requestLoad(save);
    this.status.set(stored ? `Saved “${save.name}”.`
      : `“${save.name}” could not be stored in this browser. Download it before closing the page.`);
    return null;
  }

  // --- saves -------------------------------------------------------------

  readonly saveName = signal('');
  readonly saveDialogOpen = signal(false);
  readonly saveDialogErrors = signal<readonly string[]>([]);
  readonly renamingId = signal<string | null>(null);
  readonly renameValue = signal('');
  readonly pending = signal<PendingAction | null>(null);
  readonly deletingMultiple = signal(false);
  readonly selectedSave = computed(() => this.saves().find((save) => save.id === this.loadedSave()?.id) ?? null);
  readonly saveOptions = computed(() => this.saves().map((save, index) => ({ id: index, name: save.name })));
  readonly selectedSaveIndex = computed(() => {
    const index = this.saves().findIndex((save) => save.id === this.loadedSave()?.id);
    return index < 0 ? null : index;
  });

  readonly saveProblems = computed<string[]>(() => {
    const problems: string[] = [];
    const map = this.seedMap();
    const views = this.sectionViews();
    const missing: string[] = [];

    if (map.unitId === null) {
      missing.push('a unit');
    }

    if (views[0]?.classId === null) {
      missing.push('a class');
    }

    if (missing.length > 0) {
      problems.push(`The seed still needs ${listing(missing)}.`);
    }

    for (const view of views) {
      if (view.section.exam && view.section.exam.classId === null) {
        problems.push(`${view.title} has no exam class selected.`);
      }

      view.section.rows.forEach((row, index) => {
        if (row.exam && row.exam.classId === null) {
          problems.push(`${view.title}: the exam before Lv ${this.levelOf(view, index)} has no class selected.`);
        }
      });

      if (this.endLevelOf(view) > MAX_LEVEL) {
        problems.push(`${view.title} goes past Lv ${MAX_LEVEL}; remove the extra levels.`);
      }

      view.section.comparators.forEach((comparator, index) => {
        if (comparator.classId === null) {
          problems.push(`${view.title}: comparator ${index + 1} has no class selected.`);
        }
      });
    }

    const reported = new Set<number>();

    for (const view of views) {
      const entries: { slot: number; label: string }[] = [];

      if (view.exam) {
        entries.push({
          slot: view.exam.slot,
          label: `${this.examLabel(view)} (Lv ${view.exam.level + 1} roll)`,
        });
      }

      view.section.rows.forEach((row, index) => {
        if (row.exam) {
          entries.push({
            slot: this.slotOf(view, index) - 1,
            label: `${row.exam.passed ? 'Exam' : 'Skip'} before Lv ${this.levelOf(view, index)}`,
          });
        }

        entries.push({ slot: this.slotOf(view, index), label: `Lv ${this.levelOf(view, index)}` });
      });

      for (const entry of entries) {
        if (reported.has(entry.slot)) {
          continue;
        }

        const clashing = this.rollsAt(entry.slot)
          .map((roll, statIndex) =>
            roll.state === 'conflict' ? this.statLabels[this.statKeys[statIndex]] : null,
          )
          .filter((stat): stat is string => stat !== null);

        if (clashing.length > 0) {
          reported.add(entry.slot);
          problems.push(
            `${view.title}: ${entry.label} ${clashing.join(', ')} cannot be both a hit and a miss.`,
          );
        }
      }
    }

    return problems;
  });

  readonly canSave = computed(() => this.saveProblems().length === 0);

  private readonly attemptedSave = signal(false);

  readonly visibleProblems = computed(() =>
    this.attemptedSave() ? this.saveProblems() : [],
  );

  private readonly isPristine = computed(() => {
    const map = this.seedMap();
    const only = map.sections[0];

    return (
      map.sections.length === 1 &&
      only !== undefined &&
      map.unitId === null &&
      map.statsLevel === MIN_LEVEL &&
      map.availableClassIds.length === 0 &&
      this.statKeys.every((stat) => map.startStats[stat] === null) &&
      (only.classId === null || this.state.alwaysAvailableClassIds.includes(only.classId)) &&
      only.comparators.length === 0 &&
      only.rows.length === 1 &&
      this.statKeys.every((stat) => only.rows[0].marks[stat] === 0)
    );
  });

  readonly canReset = computed(
    () => this.changeCount() > 0 || !this.isPristine(),
  );

  defaultSaveName(): string {
    const unitId = this.seedMap().unitId;
    const unit = this.units().find((u) => u.id === unitId)?.name;

    return unit ? `${unit} Growth Map` : 'Growth Map';
  }

  examCount(save: SeedSave): number {
    return save.seed.sections.length - 1;
  }

  openSaveDialog(): void {
    this.saveDialogErrors.set([]);
    this.saveDialogOpen.set(true);
  }

  closeSaveDialog(): void {
    this.saveDialogOpen.set(false);
    this.saveDialogErrors.set([]);
  }

  confirmSaveDialog(choice: SavePlanChoice): void {
    if (!this.canSave()) {
      this.attemptedSave.set(true);
      this.saveDialogErrors.set(this.saveProblems());
      return;
    }

    if (choice.mode === 'overwrite') {
      const save = this.selectedSave();
      if (!save || !this.overwrite(save)) {
        this.saveDialogErrors.set(['The active save is no longer available. Choose New Save instead.']);
        return;
      }
    } else {
      this.saveName.set(choice.name);
      this.saveToList();
    }
    this.closeSaveDialog();
  }

  saveToList(): void {
    if (!this.canSave()) {
      this.attemptedSave.set(true);
      return;
    }

    const typed = this.saveName().trim();
    const name = typed === '' ? `${this.defaultSaveName()} — ${stamp()}` : typed;
    const save = this.storage.create(name, this.currentDto());

    this.state.markSaved({ id: save.id, name: save.name });
    this.checkedSave = { id: save.id, data: this.seedCheckData(this.currentDto()) };
    this.saveName.set('');
    this.pending.set(null);
    this.attemptedSave.set(false);
    this.status.set(`Saved “${save.name}”.`);
  }

  requestLoad(save: SeedSave): void {
    this.guard({ kind: 'load', save, message: `Are you sure you want to load “${save.name}”?` }, () => this.apply(save));
  }

  selectSave(index: number | null): void {
    const save = index === null ? undefined : this.saves()[index];
    if (save) this.requestLoad(save);
  }

  requestReset(): void {
    this.guard({ kind: 'reset', message: 'Are you sure you want to start a new growth map?' }, () => this.reset());
  }

  requestOverwrite(save: SeedSave): void {
    if (!this.canSave()) {
      this.attemptedSave.set(true);
      return;
    }

    this.pending.set({
      kind: 'overwrite',
      save,
      message: `Are you sure you want to overwrite “${save.name}” with the current growth map?`,
    });
  }

  requestDelete(save: SeedSave): void {
    this.pending.set({
      kind: 'delete',
      save,
      message: `Are you sure you want to delete “${save.name}”? This cannot be undone.`,
    });
  }

  requestDeleteMultiple(ids: string[]): void {
    if (ids.length === 0) return;
    this.pending.set({
      kind: 'delete-multiple',
      ids,
      message: `Are you sure you want to delete ${ids.length} ${ids.length === 1 ? 'save' : 'saves'}? This cannot be undone.`,
    });
  }

  requestCancelDeleteMultiple(hasSelection: boolean): void {
    if (!hasSelection) {
      this.deletingMultiple.set(false);
      return;
    }
    this.pending.set({
      kind: 'cancel-delete-multiple',
      message: 'Are you sure you want to cancel? Your selection will be discarded.',
    });
  }

  confirmPending(): void {
    const action = this.pending();

    if (!action) {
      return;
    }

    this.pending.set(null);

    switch (action.kind) {
      case 'load':
        if (action.save) {
          this.apply(action.save);
        }
        break;
      case 'upload':
        if (action.file) {
          void this.read(action.file);
        }
        break;
      case 'overwrite':
        this.overwrite(action.save);
        break;
      case 'reset':
        this.reset();
        break;
      case 'mode':
        this.reset();
        this.betaView.set(action.planner === true);
        break;
      case 'setup-source':
        if (action.source) this.startSetupSource(action.source);
        break;
      case 'recruitment':
        if (action.recruitment) this.startRecruitment(action.recruitment);
        break;
      case 'unit':
        if (action.unitId !== undefined) this.startManualUnit(action.unitId);
        break;
      case 'delete':
        if (action.save) {
          this.storage.remove(action.save.id);

          if (this.loadedSave()?.id === action.save.id) {
            this.state.forgetSave();
          }

          this.status.set(`Deleted “${action.save.name}”.`);
        }
        break;
      case 'delete-multiple':
        if (action.ids) {
          this.storage.removeMany(action.ids);
          if (action.ids.includes(this.loadedSave()?.id ?? '')) {
            this.state.forgetSave();
          }
          this.status.set(`Deleted ${action.ids.length} ${action.ids.length === 1 ? 'save' : 'saves'}.`);
          this.deletingMultiple.set(false);
        }
        break;
      case 'cancel-delete-multiple':
        this.deletingMultiple.set(false);
        break;
    }
  }

  cancelPending(): void {
    this.pending.set(null);
  }

  startRename(save: SeedSave): void {
    this.renamingId.set(save.id);
    this.renameValue.set(save.name);
  }

  commitRename(): void {
    const id = this.renamingId();
    const name = this.renameValue().trim();

    if (id && name !== '') {
      this.storage.rename(id, name);
    }

    this.renamingId.set(null);
  }

  cancelRename(): void {
    this.renamingId.set(null);
  }

  download(): void {
    if (!this.canSave()) {
      this.attemptedSave.set(true);
      return;
    }

    const active = this.selectedSave();

    this.downloadSave({
      version: CURRENT_SAVE_VERSION,
      id: active?.id ?? newSaveId(),
      name: active?.name ?? `${this.defaultSaveName()} — ${stamp()}`,
      savedAt: new Date().toISOString(),
      seed: this.currentDto(),
    });
  }

  downloadSave(save: SeedSave): void {
    const blob = new Blob([JSON.stringify(save, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `${slugify(save.name)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url));
  }

  onUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    input.value = '';

    if (file) {
      this.guard({ kind: 'upload', file, message: `Are you sure you want to upload “${file.name}”?` }, () => void this.read(file));
    }
  }

  private async read(file: File): Promise<void> {
    let parsed: unknown;

    try {
      parsed = JSON.parse(await file.text());
    } catch {
      this.status.set(`“${file.name}” is not a valid JSON file.`);
      return;
    }

    try {
      const save = migrateSave(parsed);
      this.storage.upsert(save);
      this.apply(save);
    } catch (error) {
      this.status.set(
        error instanceof Error ? error.message : 'That file could not be read.',
      );
    }
  }

  private overwrite(save: SeedSave | undefined): boolean {
    const updated = save && this.storage.overwrite(save.id, this.currentDto());

    if (updated) {
      this.state.markSaved({ id: updated.id, name: updated.name });
      this.checkedSave = { id: updated.id, data: this.seedCheckData(this.currentDto()) };
      this.attemptedSave.set(false);
      this.status.set(`Updated “${updated.name}”.`);
      return true;
    }
    this.status.set('The save could not be found.');
    return false;
  }

  private reset(): void {
    this.editingPart3Level.set(false);
    this.seedFinder.reset();
    this.seedCleared.set(false);
    this.checkedSave = null;
    this.state.reset();
    this.setupSource.set('manual');
    this.recruitmentUnitId.set(null);
    this.recruitmentRouteKey.set(null);
    this.recruitmentChapterNumber.set(null);
    this.recruitmentNotice.set('');
    this.recruitmentBaseline = null;
    this.timelineResetVersion.update((version) => version + 1);
    this.renamingId.set(null);
    this.saveName.set('');
    this.attemptedSave.set(false);
  }

  private guard(action: PendingAction, run: () => void): void {
    const count = this.changeCount();

    if (count === 0) {
      run();
      return;
    }

    this.pending.set({
      ...action,
      message: `${action.message} You have ${count} unsaved change${count === 1 ? '' : 's'} that will be discarded.`,
    });
  }

  private apply(save: SeedSave): void {
    const missing = this.serializer.missingNames(save.seed);

    this.editingPart3Level.set(false);
    this.seedFinder.reset();
    this.seedCleared.set(false);
    this.checkedSave = null;
    this.state.restore(this.serializer.fromDto(save.seed), {
      id: save.id,
      name: save.name,
    });
    this.setupSource.set('saved');
    this.timelineResetVersion.update((version) => version + 1);
    this.renamingId.set(null);

    this.attemptedSave.set(false);

    this.status.set(
      missing.length === 0
        ? `Loaded “${save.name}”.`
        : `Loaded “${save.name}”, but these are no longer in the data and were left blank: ${missing.join(', ')}.`,
    );
    if (this.experimental) {
      const currentData = this.seedCheckData(this.currentDto());
      const savedData = this.seedCheckData(this.serializer.toDto(this.serializer.fromDto(save.seed)));
      this.checkedSave = currentData === savedData ? { id: save.id, data: savedData } : null;
      const view = this.focusedTimeline();
      if (view) {
        if (this.seedMap().seedFound === 'ERROR') this.seedFinder.track(true);
        else if (this.seedMap().seedFound === '' && !this.seedMap().seedPopulated && this.seedMap().unitId !== null) {
          this.seedFinder.checkSaved(view);
        }
      }
    }
  }

  private currentDto() {
    return this.serializer.toDto(this.state.snapshot());
  }

  // --- internals ---------------------------------------------------------

  private combine(
    unitId: number | null,
    classId: number | null,
    mount: Mount | null,
    mountLevel: number | null,
    level: number,
  ): GrowthRates {
    const unit = this.allUnits().find((u) => u.id === unitId) ?? null;
    const unitClass = this.classes().find((c) => c.id === classId) ?? null;

    const boostedUnit = unit && this.api.withGrowthBonus(unit);
    return boostedUnit && unitClass
      ? levelUpGrowth(boostedUnit, unitClass, level, mount, mountLevel)
      : sumGrowth(toGrowth(boostedUnit), toGrowth(unitClass), mountGrowthAt(mount, mountLevel));
  }

  private loadMounts(classId: number | null): void {
    if (classId === null || this.requestedClasses.has(classId)) {
      return;
    }

    this.requestedClasses.add(classId);
    this.api
      .getMountsForClass(classId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((mounts) =>
        this.mountsByClass.update((byClass) =>
          new Map(byClass).set(classId, mounts),
        ),
      );
  }
}

function branchKey(sectionId: number, rowId: number | null): string {
  return `${sectionId}:${rowId ?? 'exam'}`;
}

/** Rows that inform roll estimates: recorded (not predicted) level-ups that raised enough stats. */
function isReliable(row: SeedRow): boolean {
  return !row.predicted && STAT_KEYS.filter((stat) => row.marks[stat] > 0).length > MAX_UNRELIABLE_GAINS;
}

function levelSlot(firstSlot: number, rows: readonly SeedRow[], rowIndex: number): number {
  let exams = 0;

  for (let index = 0; index <= rowIndex && index < rows.length; index++) {
    exams += rows[index].exam ? 1 : 0;
  }

  return firstSlot + rowIndex + exams;
}

interface RiddenMount {
  bonus: GrowthRates;
  label: string | null;
}

function ridden(mount: Mount | null, level: number | null): RiddenMount {
  return {
    bonus: mountBonusAt(mount, level),
    label: mount && level !== null ? `${mount.name} (Bond Lv ${level})` : null,
  };
}

function familyOf(ability: StatBoostAbility): string {
  return ability.upgradeOf ?? ability.name;
}

function describeExam(sectionTitle: string, from: RowPosition): string {
  const skipped = from.level + 1;

  return `Taken in ${sectionTitle} in place of the Lv ${skipped} level up, so it uses that roll. Lv ${skipped} then comes from the roll after it.`;
}

function describeInlineExam(sectionTitle: string, level: number): string {
  return `Taken in ${sectionTitle} just before a new Lv ${level}. It uses a roll of its own, and a pass switches class from Lv ${level} on.`;
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug === '' ? 'seed-map' : slug;
}

function stamp(): string {
  const now = new Date();

  return `${now.toLocaleDateString()} ${now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function listing(parts: string[]): string {
  return parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
