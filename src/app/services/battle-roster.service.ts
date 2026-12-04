import { afterNextRender, computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { classIcons, portraitUrl } from '../icon-links';
import { baselineDistributions } from '../models/character-baseline';
import { classUnlockLevel } from '../models/class-levels';
import {
  advanceProgression,
  createProgression,
  DEFAULT_PROGRESSION_CONFIG,
  ProgressionConfig,
  ProgressionContext,
  ProgressionLevel,
  ProgressionState,
  seededRandom,
} from '../models/class-progression';
import { equippedItems, equipmentSlot, ITEMS } from '../models/equipment';
import { canEquipItem, classFromName, classHistory, combatArtLimit, learnedMagic, learnedOptions } from '../models/battle-loadout';
import {
  baseStatsOf,
  capBaseStats,
  characterKey,
  classLabel,
  GrowthRates,
  Mount,
  MAX_BASE_STATS,
  ORIGIN_CLASS,
  STAT_KEYS,
  StatKey,
  sumGrowth,
  toGrowth,
  Unit,
  UnitClass,
} from '../models/growth.models';
import {
  DistributionSummary,
  projectDistributions,
  rankOf,
  StatDistribution,
  summarize,
  shift,
  applyCeiling,
  addLevelUp,
  applyFloor,
  levelUpChances,
} from '../models/stat-distribution';
import { applyPlannedLevel, planGrowth, planProgression, plannedStats, ProgressionPlan, validPlan } from '../models/planned-progression';
import { GrowthDataService } from './growth-data.service';
import { SpoilerService } from './spoiler.service';
import { BattleGoldService, BOOSTER_PRICE, SUMMON_PRICE } from './battle-gold.service';
import { BoosterCounts, BoosterKey, STAT_BOOSTERS } from '../models/stat-boosters';

export const MAX_SAVED_UNITS = 75;
export const MAX_SESSION_UNITS = 25;
export const MAX_TOTAL_UNITS = MAX_SAVED_UNITS + MAX_SESSION_UNITS;
export const ROSTER_STORAGE_KEY = 'fe-forge.battle-roster';

export type GrowthLevel = {
  level: number;
  className: string;
  mountName: string | null;
  growth: GrowthRates;
  gains: GrowthRates;
  stats: GrowthRates;
  floors?: GrowthRates | null;
  transitionGains?: GrowthRates;
};

export type ClassProgression = {
  fromLevel: number;
  className: string;
  mountName: string | null;
  bondLevel: number | null;
};

export type RosterHistory = {
  startLevel?: number;
  startStats: GrowthRates;
  levels: GrowthLevel[];
  progression: ClassProgression[];
  boosterGains?: { level: number; gains: GrowthRates }[];
  mergeGains?: { level: number; gains: GrowthRates }[];
};

export type ProjectionRow = {
  stat: StatKey;
  actual: number;
  distribution: StatDistribution;
  summary: DistributionSummary;
  zScore: number | null;
  percentile: number;
};

export type SummonTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mystic' | 'unranked';

export interface RosterProfile {
  characterOid: string;
  unitName: string;
  source: string;
  className: string;
  displayClassName: string;
  classImage: string | null;
  portrait: string | null;
  level: number;
  experience: number;
  maxHp: number;
  stats: GrowthRates;
  mountName: string | null;
  mountBondLevel: number | null;
  equipment: string[];
  inventory: string[];
  abilities: string[];
  combatArts: string[];
  equippedMagic: string | null;
  boosters: BoosterCounts;
  battalion: string | null;
  history: RosterHistory | null;
  comparison: ProjectionRow[];
  score: number | null;
  tier: SummonTier;
  progressionState: ProgressionState | null;
  plan: ProgressionPlan | null;
}

export interface RosterUnit extends RosterProfile {
  id: number;
  sessionOnly: boolean;
}

export interface MergePreview {
  unit: RosterUnit;
  increases: GrowthRates;
}

type StoredProgressionState = Omit<ProgressionState, 'distributions'>;

type StoredUnit = {
  characterOid: string;
  unitName: string;
  source: string;
  className: string;
  level: number;
  experience?: number;
  stats: GrowthRates;
  mountName: string | null;
  mountBondLevel: number | null;
  equipment?: string[];
  inventory?: string[];
  abilities?: string[];
  combatArts?: string[];
  equippedMagic?: string | null;
  boosters?: BoosterCounts;
  battalion?: string | null;
  history: RosterHistory | null;
  progressionState: StoredProgressionState | null;
  plan?: ProgressionPlan | null;
};

@Injectable({ providedIn: 'root' })
export class BattleRosterService {
  private readonly api = inject(GrowthDataService);
  private readonly spoilers = inject(SpoilerService);
  private readonly gold = inject(BattleGoldService);

  private readonly allUnits = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });
  private readonly mounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });

  private readonly roster = signal<RosterUnit[]>([]);
  readonly summoned = this.roster.asReadonly();
  readonly storageError = signal<string | null>(null);

  readonly savedCount = computed(() => Math.min(this.roster().length, MAX_SAVED_UNITS));
  readonly sessionCount = computed(() => Math.max(0, this.roster().length - MAX_SAVED_UNITS));
  readonly atCapacity = computed(() => this.roster().length >= MAX_TOTAL_UNITS);
  readonly canSummon = computed(() => !this.atCapacity() && this.gold.canSummon());
  readonly canBuyBooster = this.gold.canBuyBooster;

  readonly summonableUnits = computed<Unit[]>(() =>
    this.api.pickableUnits(this.spoilers.filter(this.allUnits())),
  );

  private nextRosterId = 1;
  private restored = false;

  constructor() {
    afterNextRender(() => this.ensureRestored());
  }

  ensureRestored(): void {
    if (!this.restored) {
      this.restoreRoster();
    }
  }

  getByOid(characterOid: string | null): RosterUnit | null {
    if (!characterOid) return null;
    return this.roster().find((unit) => unit.characterOid === characterOid) ?? null;
  }

  summonRandom(seed?: number, config = DEFAULT_PROGRESSION_CONFIG): RosterUnit | null {
    this.ensureRestored();
    if (!this.canSummon()) return null;
    const units = this.summonableUnits();
    if (!units.length) return null;
    const random = seed === undefined ? Math.random : seededRandom(seed).next;
    const unit = units[Math.floor(random() * units.length)];
    const build = this.randomBuild(unit, 99, seed ?? Math.floor(random() * 4294967296), { ...config, maxLevel: 99 });
    const profile = this.profile(
      newCharacterOid(),
      unit.name,
      'Character',
      build.className,
      1,
      0,
      build.stats,
      build.mount?.name ?? null,
      build.mount ? config.bondLevel : null,
      [],
      [],
      null,
      build.history,
      build.state,
      build.plan,
    );
    if (!profile) return null;
    if (!this.gold.spend(SUMMON_PRICE)) {
      this.storageError.set('Could not save the summon transaction.');
      return null;
    }
    const added = this.addUnit(profile);
    if (!added && !this.gold.credit(SUMMON_PRICE)) {
      this.storageError.set('Could not save the roster or restore the summon charge.');
    }
    return added;
  }

  removeByOid(characterOid: string): void {
    this.ensureRestored();
    if (!this.roster().some((unit) => unit.characterOid === characterOid)) return;
    if (!this.gold.credit(SUMMON_PRICE)) {
      this.storageError.set('Could not save the summon refund.');
      return;
    }
    const previous = this.roster();
    this.roster.update((units) => markPersistence(units.filter((unit) => unit.characterOid !== characterOid)));
    if (!this.persistRoster()) {
      this.roster.set(previous);
      if (!this.gold.spend(SUMMON_PRICE)) this.storageError.set('Could not save the roster or reverse the summon refund.');
    }
  }

  removeSummoned(id: number): void {
    const unit = this.roster().find((entry) => entry.id === id);
    if (unit) this.removeByOid(unit.characterOid);
  }

  updateEquipment(characterOid: string, equipment: readonly string[]): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit) return null;
    const unitClass = classFromName(unit.className, this.classes());
    const owned = new Set(unit.inventory);
    const normalized = equippedItems(equipment).filter((item) => owned.has(item.Name) && canEquipItem(item, unitClass)).map((item) => item.Name);
    return this.patchUnit(characterOid, (entry) => ({ ...entry, equipment: normalized,
      equippedMagic: normalized.some((name) => equipmentSlot(ITEMS.find((item) => item.Name === name)!) === 'Weapon') ? null : entry.equippedMagic }));
  }

  addInventoryItem(characterOid: string, name: string): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    const item = ITEMS.find((entry) => entry.Name === name);
    if (!unit || !item || unit.inventory.length >= 6 || ['Black Magic', 'White Magic'].includes(item.WeaponType)) return null;
    return this.patchUnit(characterOid, (entry) => ({ ...entry, inventory: [...entry.inventory, name] }));
  }

  removeInventoryItem(characterOid: string, index: number): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit || !Number.isInteger(index) || index < 0 || index >= unit.inventory.length) return null;
    const name = unit.inventory[index];
    const inventory = unit.inventory.filter((_, position) => position !== index);
    return this.patchUnit(characterOid, (entry) => ({ ...entry, inventory,
      equipment: inventory.includes(name) ? entry.equipment : entry.equipment.filter((equipped) => equipped !== name) }));
  }

  toggleEquippedItem(characterOid: string, index: number): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    const item = unit && ITEMS.find((entry) => entry.Name === unit.inventory[index]);
    if (!unit || !item || !canEquipItem(item, classFromName(unit.className, this.classes()))) return null;
    if (unit.equipment.includes(item.Name)) return this.updateEquipment(characterOid, unit.equipment.filter((name) => name !== item.Name));
    return this.updateEquipment(characterOid, [...unit.equipment.filter((name) => {
      const current = ITEMS.find((entry) => entry.Name === name);
      return current && equipmentSlot(current) !== equipmentSlot(item);
    }), item.Name]);
  }

  equipMagic(characterOid: string, name: string | null): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit) return null;
    if (name !== null && !learnedMagic(unit.unitName, unit.level, classFromName(unit.className, this.classes()))
      .some((spell) => spell.name === name && spell.attack && spell.usable)) return null;
    return this.patchUnit(characterOid, (entry) => ({ ...entry, equippedMagic: name,
      equipment: name ? entry.equipment.filter((itemName) => {
        const item = ITEMS.find((candidate) => candidate.Name === itemName);
        return item && equipmentSlot(item) !== 'Weapon';
      }) : entry.equipment }));
  }

  updateAbilities(characterOid: string, abilities: readonly string[]): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit) return null;
    const known = learnedOptions(unit.unitName, unit.level, classHistory(this.classes(), unit.history?.progression ?? [], unit.className), 'abilities');
    if (abilities.length > 5 || new Set(abilities).size !== abilities.length || abilities.some((name) => !known.some((option) => option.name === name))) return null;
    return this.patchUnit(characterOid, (entry) => ({ ...entry, abilities: [...abilities] }));
  }

  updateCombatArts(characterOid: string, arts: readonly string[]): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit) return null;
    const known = learnedOptions(unit.unitName, unit.level, classHistory(this.classes(), unit.history?.progression ?? [], unit.className), 'arts');
    if (arts.length > combatArtLimit(classFromName(unit.className, this.classes())) || new Set(arts).size !== arts.length
      || arts.some((name) => !known.some((option) => option.name === name))) return null;
    return this.patchUnit(characterOid, (entry) => ({ ...entry, combatArts: [...arts] }));
  }

  buyBooster(characterOid: string, key: BoosterKey): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    const booster = STAT_BOOSTERS.find((entry) => entry.key === key);
    if (!unit || !booster || (unit.boosters[key] ?? 0) >= booster.max) return null;
    if (key !== 'mov' && unit.stats[key] >= MAX_BASE_STATS[key]) return null;
    if (!this.gold.spend(BOOSTER_PRICE)) return null;
    const gains = toGrowth(null);
    if (key !== 'mov') gains[key] = Math.min(booster.amount, MAX_BASE_STATS[key] - unit.stats[key]);
    const stats = sumGrowth(unit.stats, gains);
    const history = unit.history ? structuredClone(unit.history) : null;
    if (history && key !== 'mov') (history.boosterGains ??= []).push({ level: unit.level, gains });
    const state = unit.progressionState ? { ...unit.progressionState, stats: { ...stats }, distributions: { ...unit.progressionState.distributions } } : null;
    if (state) for (const stat of STAT_KEYS) state.distributions[stat] = applyCeiling(shift(state.distributions[stat], gains[stat]), MAX_BASE_STATS[stat]);
    const profile = this.profile(unit.characterOid, unit.unitName, unit.source, unit.className, unit.level, unit.experience,
      stats, unit.mountName, unit.mountBondLevel, unit.equipment, unit.abilities, unit.battalion, history, state, unit.plan);
    if (!profile) {
      this.gold.credit(BOOSTER_PRICE);
      return null;
    }
    const updated = this.patchUnit(characterOid, (entry) => ({ ...entry, ...profile, inventory: [...entry.inventory],
      combatArts: [...entry.combatArts], equippedMagic: entry.equippedMagic,
      boosters: { ...entry.boosters, [key]: (entry.boosters[key] ?? 0) + 1 } }), true);
    if (!updated && !this.gold.credit(BOOSTER_PRICE)) {
      this.storageError.set('Could not save the roster or restore the booster charge.');
    }
    return updated;
  }

  updateBattalion(characterOid: string, battalion: string | null): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit || (battalion && this.canMount(unit.className))) return null;
    return this.patchUnit(characterOid, (entry) => ({ ...this.withMount(entry, null), battalion }));
  }

  mountsFor(characterOid: string): Mount[] {
    const unit = this.getByOid(characterOid);
    const unitClass = unit ? classFromName(unit.className, this.classes()) : null;
    const type = unitClass ? this.api.mountTypeOfClass(unitClass.name) : 'None';
    return type === 'None' ? [] : this.spoilers.filter(this.mounts()).filter((mount) => mount.type === type);
  }

  updateMount(characterOid: string, mountName: string | null): RosterUnit | null {
    if (mountName && !this.mountsFor(characterOid).some((mount) => mount.name === mountName)) return null;
    return this.patchUnit(characterOid, (unit) => ({ ...this.withMount(unit, mountName), battalion: mountName ? null : unit.battalion }));
  }

  private canMount(className: string): boolean {
    const unitClass = classFromName(className, this.classes());
    return !!unitClass && this.api.mountTypeOfClass(unitClass.name) !== 'None';
  }

  private dismount(profile: RosterProfile): void {
    profile.mountName = null;
    profile.mountBondLevel = null;
    if (profile.progressionState) profile.progressionState = { ...profile.progressionState, mountId: null, bondLevel: null };
  }

  private withMount(unit: RosterUnit, mountName: string | null): RosterUnit {
    if (unit.mountName === mountName) return unit;
    const mount = mountName ? this.mounts().find((entry) => entry.name === mountName) ?? null : null;
    const bondLevel = mount ? DEFAULT_PROGRESSION_CONFIG.bondLevel : null;
    return {
      ...unit,
      mountName: mount?.name ?? null,
      mountBondLevel: bondLevel,
      progressionState: unit.progressionState ? { ...unit.progressionState, mountId: mount?.id ?? null, bondLevel } : null,
    };
  }

  awardExperience(characterOid: string, expGain: number, config = DEFAULT_PROGRESSION_CONFIG): RosterUnit | null {
    if (!Number.isFinite(expGain) || expGain <= 0) return this.getByOid(characterOid);
    const existing = this.getByOid(characterOid);
    if (!existing) return null;
    if (existing.level >= config.maxLevel) return existing;
    const totalExp = existing.experience + Math.floor(expGain);
    const levelsGained = Math.floor(totalExp / 100);
    const nextLevel = Math.min(config.maxLevel, existing.level + levelsGained);
    const remainingExp = nextLevel >= config.maxLevel ? 0 : totalExp % 100;
    if (nextLevel > existing.level) {
      this.levelUnit(characterOid, nextLevel, config, remainingExp);
      return this.getByOid(characterOid);
    }
    return this.patchUnit(characterOid, (unit) => ({ ...unit, experience: remainingExp }));
  }

  levelUnit(
    characterOid: string,
    targetLevel: number,
    config = DEFAULT_PROGRESSION_CONFIG,
    experience?: number,
  ): RosterUnit | null {
    const existing = this.getByOid(characterOid);
    if (!existing || targetLevel <= existing.level) return existing;
    const updated = this.prepareLevelUnit(existing, targetLevel, config, experience);
    if (!updated) return existing;
    this.roster.update((entries) => markPersistence(entries.map((entry) => entry.characterOid === characterOid ? updated : entry)));
    this.persistRoster();
    return updated;
  }

  private prepareLevelUnit(existing: RosterUnit, targetLevel: number, config = DEFAULT_PROGRESSION_CONFIG,
    experience?: number): RosterUnit | null {
    const unit = this.findUnit(existing.unitName);
    if (!unit) return null;
    if (targetLevel <= existing.level) return existing;
    if (existing.plan && existing.progressionState && existing.history) {
      return this.advancePlannedUnit(existing, Math.min(targetLevel, 99), experience);
    }
    const activeClassId = existing.progressionState?.classId
      ?? this.classes().find((candidate) => candidate.name === existing.className)?.id;
    const activeMountId = existing.progressionState?.mountId
      ?? this.mounts().find((mount) => mount.name === existing.mountName)?.id;
    const context = this.progressionContext(unit, activeClassId, activeMountId);
    let state = existing.progressionState;
    if (!state) {
      let seed = 2166136261;
      for (const letter of JSON.stringify([existing.characterOid, existing.unitName, existing.level, existing.stats])) {
        seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
      }
      state = createProgression(unit, seed, context, config, {
        level: existing.level,
        stats: existing.stats,
        unitClass: this.classes().find((candidate) => candidate.name === existing.className) ?? null,
        mount: this.mounts().find((mount) => mount.name === existing.mountName) ?? null,
        bondLevel: existing.mountBondLevel,
        allowClassChanges: existing.source === 'Character',
      });
      if (existing.history) {
        state.distributions = this.historyDistributions(existing.history, existing.level);
        state.visitedClassIds = this.classes()
          .filter((candidate) =>
            existing.history!.progression.some((step) => step.className === classLabel(candidate.name, unit)),
          )
          .map((candidate) => candidate.id);
        state.lastChangeLevel = existing.history.progression.at(-1)?.fromLevel ?? existing.level;
      }
    }
    const result = advanceProgression(unit, state, targetLevel, context, config);
    const history = structuredClone(
      existing.history ?? {
        startLevel: existing.level,
        startStats: existing.stats,
        levels: [],
        progression: [{
          fromLevel: existing.level,
          className: existing.displayClassName,
          mountName: existing.mountName,
          bondLevel: existing.mountBondLevel,
        }],
      },
    );
    this.recordLevels(unit, history, result.levels, config);
    const currentClass = this.classes().find((candidate) => candidate.id === result.state.classId);
    const mount = this.mounts().find((candidate) => candidate.id === result.state.mountId);
    const nextExp = experience ?? existing.experience;
    const profile = this.profile(
      existing.characterOid,
      unit.name,
      existing.source,
      currentClass?.name ?? existing.className,
      result.state.level,
      nextExp,
      result.state.stats,
      mount?.name ?? null,
      mount ? result.state.bondLevel ?? config.bondLevel : null,
      existing.equipment,
      existing.abilities,
      existing.battalion,
      history,
      result.state,
    );
    if (!profile) return existing;
    profile.inventory = [...existing.inventory];
    profile.boosters = { ...existing.boosters };
    profile.combatArts = existing.combatArts.slice(0, combatArtLimit(currentClass ?? null));
    if (!this.canMount(profile.className)) this.dismount(profile);
    if (profile.mountName) profile.battalion = null;
    const activeClass = currentClass ?? null;
    profile.equipment = profile.equipment.filter((name) => {
      const item = ITEMS.find((candidate) => candidate.Name === name);
      return !!item && canEquipItem(item, activeClass);
    });
    profile.equippedMagic = existing.equippedMagic && learnedMagic(unit.name, result.state.level, activeClass)
      .some((spell) => spell.name === existing.equippedMagic && spell.attack && spell.usable) ? existing.equippedMagic : null;
    return { ...profile, id: existing.id, sessionOnly: existing.sessionOnly };
  }

  previewMerge(baseOid: string, donorOid: string): MergePreview | null {
    this.ensureRestored();
    const base = this.getByOid(baseOid);
    const donor = this.getByOid(donorOid);
    if (!base || !donor || baseOid === donorOid || base.unitName !== donor.unitName) return null;
    const level = Math.max(base.level, donor.level);
    const advancedBase = this.prepareLevelUnit(base, level);
    const advancedDonor = this.prepareLevelUnit(donor, level);
    if (!advancedBase || !advancedDonor) return null;
    const stats = capBaseStats(Object.fromEntries(STAT_KEYS.map((stat) =>
      [stat, Math.max(advancedBase.stats[stat], advancedDonor.stats[stat])])) as GrowthRates);
    const gains = Object.fromEntries(STAT_KEYS.map((stat) => [stat, stats[stat] - advancedBase.stats[stat]])) as GrowthRates;
    const history = advancedBase.history ? structuredClone(advancedBase.history) : null;
    if (history && STAT_KEYS.some((stat) => gains[stat] > 0)) (history.mergeGains ??= []).push({ level, gains });
    const state = advancedBase.progressionState ? { ...advancedBase.progressionState, stats: { ...stats },
      distributions: { ...advancedBase.progressionState.distributions } } : null;
    if (state) for (const stat of STAT_KEYS) state.distributions[stat] = applyCeiling(shift(state.distributions[stat], gains[stat]), MAX_BASE_STATS[stat]);
    const profile = this.profile(baseOid, advancedBase.unitName, advancedBase.source, advancedBase.className, level,
      advancedBase.experience, stats, advancedBase.mountName, advancedBase.mountBondLevel, advancedBase.equipment,
      advancedBase.abilities, advancedBase.battalion, history, state, advancedBase.plan);
    if (!profile) return null;
    const merged: RosterUnit = { ...advancedBase, ...profile, inventory: [...advancedBase.inventory],
      combatArts: [...advancedBase.combatArts], equippedMagic: advancedBase.equippedMagic,
      boosters: { ...advancedBase.boosters }, id: base.id, sessionOnly: base.sessionOnly };
    const increases = Object.fromEntries(STAT_KEYS.map((stat) => [stat, merged.stats[stat] - base.stats[stat]])) as GrowthRates;
    return { unit: merged, increases };
  }

  mergeUnits(baseOid: string, donorOid: string): RosterUnit | null {
    const preview = this.previewMerge(baseOid, donorOid);
    if (!preview) return null;
    const previous = this.roster();
    this.roster.set(markPersistence(previous.filter((unit) => unit.characterOid !== donorOid)
      .map((unit) => unit.characterOid === baseOid ? preview.unit : unit)));
    if (!this.persistRoster()) {
      this.roster.set(previous);
      return null;
    }
    return this.getByOid(baseOid);
  }

  levelSummoned(id: number, targetLevel: number, config = DEFAULT_PROGRESSION_CONFIG): void {
    const existing = this.roster().find((entry) => entry.id === id);
    if (existing) {
      this.levelUnit(existing.characterOid, targetLevel, config);
    }
  }

  previewProgression(characterOid: string): RosterUnit | null {
    const unit = this.getByOid(characterOid);
    if (!unit) return null;
    if (!unit.plan || unit.level >= 99) return unit;
    return this.advancePlannedUnit(unit, 99) ?? unit;
  }

  comparisonAtLevel(characterOid: string, level: number, preview: RosterUnit): ProjectionRow[] {
    const current = this.getByOid(characterOid);
    const unit = current ? this.findUnit(current.unitName) : null;
    const history = preview.history;
    if (!current || !unit || !history || !Number.isInteger(level)
      || level < (history.startLevel ?? 1) || level > preview.level) return [];
    const recorded = level === (history.startLevel ?? 1) ? history.startStats
      : history.levels.find((row) => row.level === level)?.stats;
    if (!recorded) return [];
    const events = [...(history.boosterGains ?? []), ...(history.mergeGains ?? [])]
      .filter((entry) => entry.level === level).map((entry) => entry.gains);
    const stats = level === current.level ? current.stats : capBaseStats(sumGrowth(recorded, ...events));
    const distributions = baselineDistributions(this.api.withGrowthBonus(unit), level, this.classes(), {
      mounts: this.mounts(), mountTypeOfClass: (name) => this.api.mountTypeOfClass(name),
    });
    return STAT_KEYS.map((stat) => {
      const distribution = distributions[stat];
      const summary = summarize(distribution);
      return { stat, actual: stats[stat], distribution, summary,
        zScore: summary.sd > 1e-8 ? (stats[stat] - summary.mean) / summary.sd : null,
        percentile: rankOf(distribution, stats[stat]).percentile };
    });
  }

  private advancePlannedUnit(existing: RosterUnit, targetLevel: number, experience?: number): RosterUnit | null {
    const unit = this.findUnit(existing.unitName);
    if (!unit || !existing.plan || !existing.progressionState || !existing.history) return null;
    const history = structuredClone(existing.history);
    let state = { ...existing.progressionState, stats: { ...existing.stats }, distributions: { ...existing.progressionState.distributions } };
    while (state.level < targetLevel) {
      const step = existing.plan.levels[state.level - (existing.plan.startLevel ?? 1)];
      if (!step) return null;
      const nextStats = applyPlannedLevel(state.stats, step);
      const growth = planGrowth(step.growth);
      const chances = levelUpChances(growth);
      const distributions = { ...state.distributions };
      const gains = toGrowth(null);
      const transitionGains = toGrowth(null);
      for (const [index, stat] of STAT_KEYS.entries()) {
        distributions[stat] = applyCeiling(addLevelUp(distributions[stat], chances[stat]), MAX_BASE_STATS[stat]);
        if (step.floors) distributions[stat] = applyCeiling(applyFloor(distributions[stat], step.floors[index]), MAX_BASE_STATS[stat]);
        gains[stat] = nextStats[stat] - state.stats[stat];
        transitionGains[stat] = Math.max(0, nextStats[stat] - Math.min(MAX_BASE_STATS[stat], state.stats[stat] + step.gains[index]));
      }
      const activeClass = this.classes().find((candidate) => candidate.id === state.classId);
      const activeMount = this.mounts().find((candidate) => candidate.id === state.mountId);
      const nextLevel = state.level + 1;
      history.levels.push({ level: nextLevel, className: classLabel(activeClass?.name ?? ORIGIN_CLASS, unit),
        mountName: activeMount?.name ?? null, growth, gains, stats: { ...nextStats },
        floors: step.floors ? planGrowth(step.floors) : null, transitionGains });
      const classId = step.change ? step.classId : state.classId;
      const mountId = step.change ? step.mountId : state.mountId;
      const bondLevel = step.change ? step.bondLevel : state.bondLevel ?? null;
      const nextClass = this.classes().find((candidate) => candidate.id === classId);
      const nextMount = this.mounts().find((candidate) => candidate.id === mountId);
      if (step.change && nextClass) history.progression.push({ fromLevel: nextLevel,
        className: classLabel(nextClass.name, unit), mountName: nextMount?.name ?? null, bondLevel });
      state = { ...state, level: nextLevel, stats: nextStats, distributions, classId, mountId, bondLevel,
        lastChangeLevel: step.change ? nextLevel : state.lastChangeLevel,
        visitedClassIds: classId !== null && !state.visitedClassIds.includes(classId)
          ? [...state.visitedClassIds, classId] : state.visitedClassIds };
    }
    const unitClass = this.classes().find((candidate) => candidate.id === state.classId) ?? null;
    const mount = this.mounts().find((candidate) => candidate.id === state.mountId) ?? null;
    const profile = this.profile(existing.characterOid, existing.unitName, existing.source, unitClass?.name ?? existing.className,
      state.level, experience ?? existing.experience, state.stats, mount?.name ?? null, mount ? state.bondLevel ?? null : null,
      existing.equipment, existing.abilities, existing.battalion, history, state, existing.plan);
    if (!profile) return null;
    profile.inventory = [...existing.inventory];
    profile.boosters = { ...existing.boosters };
    profile.combatArts = existing.combatArts.slice(0, combatArtLimit(unitClass));
    if (!this.canMount(profile.className)) this.dismount(profile);
    if (profile.mountName) profile.battalion = null;
    profile.equipment = profile.equipment.filter((name) => {
      const item = ITEMS.find((candidate) => candidate.Name === name);
      return !!item && canEquipItem(item, unitClass);
    });
    profile.equippedMagic = existing.equippedMagic && learnedMagic(unit.name, state.level, unitClass)
      .some((spell) => spell.name === existing.equippedMagic && spell.attack && spell.usable) ? existing.equippedMagic : null;
    return { ...profile, id: existing.id, sessionOnly: existing.sessionOnly };
  }

  private patchUnit(characterOid: string, transform: (unit: RosterUnit) => RosterUnit, requireSave = false): RosterUnit | null {
    let updated: RosterUnit | null = null;
    const previous = this.roster();
    this.roster.update((entries) =>
      entries.map((entry) => {
        if (entry.characterOid !== characterOid) return entry;
        updated = transform(entry);
        return updated;
      }),
    );
    if (updated) {
      if (!this.persistRoster() && requireSave) {
        this.roster.set(previous);
        return null;
      }
    }
    return updated;
  }

  private addUnit(profile: RosterProfile): RosterUnit | null {
    const previous = this.roster();
    const next: RosterUnit = {
      ...profile,
      id: this.nextRosterId++,
      sessionOnly: this.roster().length >= MAX_SAVED_UNITS,
    };
    this.roster.update((units) => markPersistence([...units, next]));
    if (!this.persistRoster()) {
      this.roster.set(previous);
      return null;
    }
    return next;
  }

  private persistRoster(): boolean {
    const units: StoredUnit[] = this.roster()
      .slice(0, MAX_SAVED_UNITS)
      .map(({
        characterOid, unitName, source, className, level, experience, stats,
        mountName, mountBondLevel, equipment, inventory, abilities, combatArts, equippedMagic, boosters, battalion, history, progressionState, plan,
      }) => ({
        characterOid,
        unitName,
        source,
        className,
        level,
        experience,
        stats,
        mountName,
        mountBondLevel,
        equipment,
        inventory,
        abilities,
        combatArts,
        equippedMagic,
        boosters,
        battalion,
        history,
        plan,
        progressionState: progressionState ? stripDistributions(progressionState) : null,
      }));
    try {
      localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify({ version: 1, units }));
      this.storageError.set(null);
      return true;
    } catch {
      this.storageError.set('Browser storage is unavailable. Saved roster changes may not survive a reload.');
      return false;
    }
  }

  private restoreRoster(): void {
    this.restored = true;
    try {
      const raw = localStorage.getItem(ROSTER_STORAGE_KEY);
      if (!raw) return;
      const stored: unknown = JSON.parse(raw);
      if (!isRecord(stored) || stored['version'] !== 1 || !Array.isArray(stored['units'])) return;
      const restored: RosterUnit[] = [];
      let migrated = false;
      let canSaveMigration = stored['units'].length <= MAX_SAVED_UNITS;
      for (const entry of stored['units']) {
        if (restored.length >= MAX_SAVED_UNITS) break;
        if (
          !isRecord(entry)
          || typeof entry['unitName'] !== 'string'
          || typeof entry['className'] !== 'string'
          || typeof entry['source'] !== 'string'
          || !validStats(entry['stats'])
          || typeof entry['level'] !== 'number'
          || !Number.isInteger(entry['level'])
          || entry['level'] < 1
          || entry['level'] > 99
          || !nullableString(entry['mountName'])
          || !validBond(entry['mountBondLevel'])
        ) continue;
        const history = entry['history'];
        if (history !== null && !validHistory(history, entry['level'])) continue;
        const characterOid = typeof entry['characterOid'] === 'string' && entry['characterOid'].trim()
          ? entry['characterOid']
          : newCharacterOid();
        const experience = typeof entry['experience'] === 'number' && Number.isInteger(entry['experience'])
          && entry['experience'] >= 0 && entry['experience'] < 100
          ? entry['experience']
          : 0;
        const equipment = validStringArray(entry['equipment'])
          ? equippedItems(entry['equipment']).map((item) => item.Name)
          : [];
        const abilities = validStringArray(entry['abilities']) ? [...entry['abilities']] : [];
        const inventory = validStringArray(entry['inventory']) ? entry['inventory'].slice(0, 6) : [...equipment];
        const combatArts = validStringArray(entry['combatArts']) ? entry['combatArts'] : [];
        const equippedMagic = nullableString(entry['equippedMagic']) ? entry['equippedMagic'] : null;
        const boosters = isRecord(entry['boosters']) ? Object.fromEntries(STAT_BOOSTERS.flatMap(({ key, max }) => {
          const value = (entry['boosters'] as Record<string, unknown>)[key];
          return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? [[key, value]] : [];
        })) as BoosterCounts : {};
        const battalion = !entry['mountName'] && nullableString(entry['battalion']) ? entry['battalion'] : null;
        const progressionState = restoreProgressionState(
          entry['progressionState'],
          entry['level'],
          entry['stats'],
          history ? this.historyDistributions(history, entry['level']) : null,
        );
        const savedPlan = validPlan(entry['plan']) && (entry['plan'].startLevel ?? 1) <= entry['level'] ? entry['plan'] : null;
        if (entry['plan'] != null && !savedPlan) canSaveMigration = false;
        let profile = this.profile(
          characterOid,
          entry['unitName'],
          entry['source'],
          entry['className'],
          entry['level'],
          experience,
          entry['stats'],
          entry['mountName'],
          entry['mountBondLevel'],
          equipment,
          abilities,
          battalion,
          history,
          progressionState,
          savedPlan,
        );
        if (profile) {
          if (!this.canMount(profile.className)) this.dismount(profile);
          profile.inventory = inventory;
          profile.combatArts = combatArts;
          profile.equippedMagic = equippedMagic;
          profile.boosters = boosters;
          if (entry['plan'] == null && profile.source === 'Character') {
            profile = this.planExistingUnit(profile);
            migrated = true;
          }
          restored.push({ ...profile, id: this.nextRosterId++, sessionOnly: false });
        }
      }
      this.roster.set(markPersistence(restored));
      if (migrated && canSaveMigration && restored.length === stored['units'].length) this.persistRoster();
    } catch {
      this.storageError.set('The saved battle roster could not be loaded.');
    }
  }

  private planExistingUnit(existing: RosterProfile): RosterProfile {
    const unit = this.findUnit(existing.unitName);
    if (!unit) return existing;
    const unitClass = classFromName(existing.className, this.classes());
    const mount = this.mounts().find((candidate) => candidate.name === existing.mountName) ?? null;
    const context = this.progressionContext(unit, unitClass?.id, mount?.id);
    let seed = 2166136261;
    for (const letter of JSON.stringify([existing.characterOid, existing.unitName, existing.level, existing.stats])) {
      seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
    }
    const history = existing.history ?? { startLevel: existing.level, startStats: { ...existing.stats }, levels: [],
      progression: [{ fromLevel: existing.level, className: existing.displayClassName,
        mountName: existing.mountName, bondLevel: existing.mountBondLevel }] };
    const state = existing.progressionState ?? createProgression(unit, seed, context, DEFAULT_PROGRESSION_CONFIG, {
      level: existing.level, stats: existing.stats, unitClass, mount, bondLevel: existing.mountBondLevel,
      allowClassChanges: true,
    });
    if (!existing.progressionState && existing.history) {
      state.distributions = this.historyDistributions(existing.history, existing.level);
      state.visitedClassIds = this.classes().filter((candidate) => existing.history!.progression
        .some((step) => step.className === classLabel(candidate.name, unit))).map((candidate) => candidate.id);
      state.lastChangeLevel = existing.history.progression.at(-1)?.fromLevel ?? existing.level;
    }
    const result = advanceProgression(unit, state, 99, context);
    const plan = planProgression(result.levels, existing.level);
    const updated = this.profile(existing.characterOid, existing.unitName, existing.source, existing.className,
      existing.level, existing.experience, existing.stats, existing.mountName, existing.mountBondLevel,
      existing.equipment, existing.abilities, existing.battalion, history, state, plan);
    return updated ? { ...updated, inventory: existing.inventory, combatArts: existing.combatArts,
      equippedMagic: existing.equippedMagic, boosters: existing.boosters } : existing;
  }

  private progressionContext(unit: Unit, activeClassId?: number, activeMountId?: number): ProgressionContext {
    const fixed = this.api.fixedClassForUnit(unit);
    return {
      classes: this.classes().filter((candidate) =>
        candidate.id === activeClassId
        || candidate.id === fixed?.id
        || candidate.rank === 'Master'
        || candidate.rank === 'Divine'
        || !this.spoilers.isSpoiler(candidate),
      ),
      mounts: this.spoilers.filterKeeping(this.mounts(), activeMountId ?? null),
      canUseClass: (character, candidate) => this.api.canUseClass(character, candidate),
      unlockLevel: classUnlockLevel,
      mountTypeOfClass: (name) => this.api.mountTypeOfClass(name),
      growthUnit: (character) => this.api.withGrowthBonus(character),
    };
  }

  private randomBuild(unit: Unit, targetLevel: number, seed: number, config: ProgressionConfig) {
    const context = this.progressionContext(unit);
    const start = createProgression(unit, seed, context, config);
    const unitClass = this.classes().find((candidate) => candidate.id === start.classId);
    const startMount = this.mounts().find((candidate) => candidate.id === start.mountId);
    const history: RosterHistory = {
      startLevel: 1,
      startStats: { ...start.stats },
      levels: [],
      progression: [{
        fromLevel: 1,
        className: classLabel(unitClass?.name ?? ORIGIN_CLASS, unit),
        mountName: startMount?.name ?? null,
        bondLevel: startMount ? config.bondLevel : null,
      }],
    };
    const result = advanceProgression(unit, start, targetLevel, context, config);
    return {
      state: start,
      history,
      stats: start.stats,
      className: unitClass?.name ?? ORIGIN_CLASS,
      mount: startMount ?? null,
      plan: planProgression(result.levels),
    };
  }

  private recordLevels(unit: Unit, history: RosterHistory, levels: readonly ProgressionLevel[], config: ProgressionConfig): void {
    for (const row of levels) {
      const activeClass = this.classes().find((candidate) => candidate.id === row.activeClassId);
      const activeMount = this.mounts().find((candidate) => candidate.id === row.activeMountId);
      history.levels.push({
        level: row.state.level,
        className: classLabel(activeClass?.name ?? ORIGIN_CLASS, unit),
        mountName: activeMount?.name ?? null,
        growth: row.growth,
        gains: sumGrowth(row.gains, row.transitionGains),
        stats: { ...row.state.stats },
        floors: row.floors,
        transitionGains: row.transitionGains,
      });
      if (row.change) {
        const unitClass = this.classes().find((candidate) => candidate.id === row.state.classId)!;
        const mount = this.mounts().find((candidate) => candidate.id === row.state.mountId);
        history.progression.push({
          fromLevel: row.state.level,
          className: classLabel(unitClass.name, unit),
          mountName: mount?.name ?? null,
          bondLevel: mount ? config.bondLevel : null,
        });
      }
    }
  }

  private historyDistributions(history: RosterHistory, level: number): Record<StatKey, StatDistribution> {
    return projectDistributions(history.startStats, history.startLevel ?? 1, level, {
      growthAt: (fromLevel) => history.levels.find((row) => row.level === fromLevel + 1)?.growth ?? null,
      floorsAt: (at) => history.levels.find((row) => row.level === at)?.floors ?? null,
      gainsAt: (at) => {
        const entries = [...(history.boosterGains ?? []), ...(history.mergeGains ?? [])].filter((entry) => entry.level === at);
        return entries.length ? sumGrowth(...entries.map((entry) => entry.gains)) : null;
      },
    });
  }

  private profile(
    characterOid: string,
    unitName: string,
    source: string,
    className: string,
    level: number,
    experience: number,
    inputStats: Partial<Record<StatKey, number | null>> | null,
    mountName: string | null = null,
    mountBondLevel: number | null = null,
    equipment: readonly string[] = [],
    abilities: readonly string[] = [],
    battalion: string | null = null,
    history: RosterHistory | null = null,
    progressionState: ProgressionState | null = null,
    plan: ProgressionPlan | null = null,
  ): RosterProfile | null {
    const unit = this.findUnit(unitName);
    if (!unit) return null;
    const baseStats = baseStatsOf(unit.name) ?? toGrowth(unit);
    const stats = capBaseStats(Object.fromEntries(STAT_KEYS.map((stat) => [stat, inputStats?.[stat] ?? baseStats[stat]])) as GrowthRates);
    const imageClassName = className === ORIGIN_CLASS ? (unit.origin === 'God' ? '' : unit.origin) : className;
    const classImage = classIcons(imageClassName).find((icon) => icon.label === unit.gender)?.src ?? null;
    const distributions = history
      ? baselineDistributions(this.api.withGrowthBonus(unit), plan ? 99 : level, this.classes(), {
          mounts: this.mounts(),
          mountTypeOfClass: (name) => this.api.mountTypeOfClass(name),
        })
      : null;
    const ratedStats = plan ? plannedStats(stats, level, plan) : stats;
    const comparison: ProjectionRow[] = distributions
      ? STAT_KEYS.map((stat) => {
          const distribution = distributions[stat];
          const summary = summarize(distribution);
          return {
            stat,
            actual: ratedStats[stat],
            distribution,
            summary,
            zScore: summary.sd > 1e-8 ? (ratedStats[stat] - summary.mean) / summary.sd : null,
            percentile: rankOf(distribution, ratedStats[stat]).percentile,
          };
        })
      : [];
    const variance = comparison.reduce((total, row) => total + row.summary.sd ** 2, 0);
    const score = history
      ? (variance > 1e-8
          ? comparison.reduce((total, row) => total + row.actual - row.summary.mean, 0) / Math.sqrt(variance)
          : 0)
      : null;
    const tier: SummonTier = score === null ? 'unranked'
      : score >= 3 ? 'mystic'
      : score >= 2 ? 'legendary'
      : score >= 1.5 ? 'epic'
      : score >= 1 ? 'rare'
      : score >= 0.5 ? 'uncommon'
      : 'common';
    return {
      characterOid,
      unitName: unit.name,
      source,
      className,
      displayClassName: classLabel(className, unit),
      classImage,
      portrait: portraitUrl(unit.name),
      level: Math.max(1, level),
      experience,
      maxHp: stats.hp,
      stats,
      mountName,
      mountBondLevel,
      equipment: [...equipment],
      inventory: [...equipment],
      abilities: [...abilities],
      combatArts: [],
      equippedMagic: null,
      boosters: {},
      battalion,
      history,
      comparison,
      score,
      tier,
      progressionState: progressionState ? { ...progressionState, stats: capBaseStats(progressionState.stats),
        distributions: Object.fromEntries(STAT_KEYS.map((stat) => [stat,
          applyCeiling(progressionState.distributions[stat], MAX_BASE_STATS[stat])])) as Record<StatKey, StatDistribution> } : null,
      plan,
    };
  }

  private findUnit(unitName: string): Unit | null {
    const key = characterKey(unitName);
    return this.allUnits().find((unit) => unit.name === unitName)
      ?? this.allUnits().find((unit) => characterKey(unit.name) === key)
      ?? null;
  }
}

function newCharacterOid(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function markPersistence(units: readonly RosterUnit[]): RosterUnit[] {
  return units.map((unit, index) => {
    const sessionOnly = index >= MAX_SAVED_UNITS;
    return unit.sessionOnly === sessionOnly ? unit : { ...unit, sessionOnly };
  });
}

function stripDistributions(state: ProgressionState): StoredProgressionState {
  const { distributions: _omit, ...rest } = state;
  return rest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validStats(value: unknown): value is GrowthRates {
  return isRecord(value) && STAT_KEYS.every((stat) => typeof value[stat] === 'number' && Number.isFinite(value[stat]));
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function validStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function validBond(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5);
}

function validProgression(value: unknown, level: number): value is ClassProgression[] {
  return Array.isArray(value) && value.every((step: unknown) =>
    isRecord(step)
    && typeof step['fromLevel'] === 'number'
    && Number.isInteger(step['fromLevel'])
    && step['fromLevel'] >= 1
    && step['fromLevel'] <= level
    && typeof step['className'] === 'string'
    && nullableString(step['mountName'])
    && validBond(step['bondLevel']),
  );
}

function validHistory(value: unknown, level: number): value is RosterHistory {
  const startLevel = isRecord(value) && typeof value['startLevel'] === 'number' ? value['startLevel'] : 1;
  if (
    !isRecord(value)
    || !validStats(value['startStats'])
    || !Array.isArray(value['levels'])
    || !Number.isInteger(startLevel)
    || startLevel < 1
    || startLevel > level
    || value['levels'].length !== level - startLevel
  ) return false;
  return value['levels'].every((row: unknown, index: number) =>
    isRecord(row)
    && row['level'] === startLevel + index + 1
    && typeof row['className'] === 'string'
    && nullableString(row['mountName'])
    && validStats(row['growth'])
    && validStats(row['gains'])
    && validStats(row['stats'])
    && (row['floors'] === undefined || row['floors'] === null || validStats(row['floors'])),
  ) && validProgression(value['progression'], level)
    && ['boosterGains', 'mergeGains'].every((key) => value[key] === undefined || (Array.isArray(value[key])
      && (value[key] as unknown[]).every((entry: unknown) => isRecord(entry)
        && typeof entry['level'] === 'number' && Number.isInteger(entry['level'])
        && entry['level'] >= startLevel && entry['level'] <= level && validStats(entry['gains']))));
}

function validDistributions(value: unknown): value is Record<StatKey, StatDistribution> {
  return isRecord(value) && STAT_KEYS.every((stat) => {
    const distribution = value[stat];
    return isRecord(distribution)
      && typeof distribution['min'] === 'number'
      && Number.isInteger(distribution['min'])
      && Array.isArray(distribution['probs'])
      && distribution['probs'].length > 0
      && distribution['probs'].length <= 121
      && distribution['probs'].every((probability: unknown) =>
        typeof probability === 'number' && Number.isFinite(probability) && probability >= 0 && probability <= 1,
      );
  });
}

function restoreProgressionState(
  value: unknown,
  level: number,
  stats: GrowthRates,
  fallbackDistributions: Record<StatKey, StatDistribution> | null,
): ProgressionState | null {
  if (
    !isRecord(value)
    || value['version'] !== 1
    || value['level'] !== level
    || !validStats(value['stats'])
    || !STAT_KEYS.every((stat) => (value['stats'] as GrowthRates)[stat] === stats[stat])
    || typeof value['archetype'] !== 'string'
    || !Object.keys(DEFAULT_PROGRESSION_CONFIG.archetypes).includes(value['archetype'])
    || typeof value['allowClassChanges'] !== 'boolean'
    || !validStats(value['modifiers'])
    || (value['bondLevel'] !== undefined && !validBond(value['bondLevel']))
    || (value['lastPromotionLevel'] !== undefined && (
      typeof value['lastPromotionLevel'] !== 'number'
      || !Number.isInteger(value['lastPromotionLevel'])
      || value['lastPromotionLevel'] < 1
      || value['lastPromotionLevel'] > level
    ))
    || (value['earlyPromotionTier'] !== undefined && (
      typeof value['earlyPromotionTier'] !== 'number'
      || !Number.isInteger(value['earlyPromotionTier'])
      || value['earlyPromotionTier'] < 0
      || value['earlyPromotionTier'] >= DEFAULT_PROGRESSION_CONFIG.tiers.length
    ))
    || !Array.isArray(value['visitedClassIds'])
    || !value['visitedClassIds'].every(Number.isInteger)
  ) return null;
  if (
    !['progressionRng', 'growthRng', 'lastChangeLevel'].every((key) =>
      typeof value[key] === 'number' && Number.isInteger(value[key]) && value[key] >= 0,
    )
    || !['classId', 'mountId'].every((key) =>
      value[key] === null || (typeof value[key] === 'number' && Number.isInteger(value[key])),
    )
  ) return null;
  const distributions = validDistributions(value['distributions']) ? value['distributions'] : fallbackDistributions;
  if (!distributions) return null;
  return { ...(value as Omit<ProgressionState, 'distributions'>), distributions };
}
