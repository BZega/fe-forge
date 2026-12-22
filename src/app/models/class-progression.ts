import { baseStatsOf, capBaseStats, ClassRank, GrowthRates, hasBondLevels, MAX_BASE_STATS, Mount, MountType, SKILL_KEYS, SkillKey, STAT_KEYS, StatKey, sumGrowth, toGrowth, Unit, UnitClass, WEAPON_KEYS } from './growth.models';
import { assignedStatBonus, MAX_EXTRA_BONUS } from './bonuses';
import { addLevelUp, applyCeiling, applyFloor, DistributionSummary, levelUpChances, pointDistribution, StatDistribution, summarize } from './stat-distribution';
import { levelUpGrowth } from './recruitment.models';
import classMountTypes from '../data/class-mount-types.json';

export type ProgressionArchetype = 'traditionalist' | 'specialist' | 'opportunist' | 'adventurer' | 'wildcard';
export interface PromotionWindow {
  startLevel: number;
  initialChance: number;
  gateChance: number;
  guaranteedLevel: number;
  exponent: number;
}
export interface ProgressionConfig {
  tiers: readonly { ranks: readonly ClassRank[]; gate: number; promotion?: Partial<PromotionWindow> }[];
  promotionDefaults: { initialChance: number; gateChance: number; guaranteedDelay: number; exponent: number };
  divineReclassChance: number;
  reclass: { lateralChance: number; lowerChance: number; cooldown: number };
  changeChances: readonly { minimumLevels: number; chance: number }[];
  tierUnlockBonus: number;
  tierUnlockBonusDecay: number;
  tierPreference: { stepMultiplier: number; decayWindow: number; minimumWeight: number };
  earlyTiers: { minimumWeight: number; downgradeMultiplier: number; exponent: number };
  maxLevel: number;
  bondLevel: number;
  weights: { masteryBoon: number; masteryBane: number; weaponContinuity: number; roleContinuity: number };
  movementAffinity: { boon: number; bane: number; dualOrniusMultiplier: number; armorBoon: number; armorBane: number };
  growthAffinity: { strength: number; stats: readonly StatKey[] };
  archetypes: Readonly<Record<ProgressionArchetype, { probability: number; affinity: number; continuity: number; statFit: number }>>;
  roles: Readonly<Record<'physical' | 'magical' | 'hybrid', Partial<Record<StatKey, number>>>>;
  statFitLimit: number;
  candidateRoleInfluence: number;
}

export const DEFAULT_PROGRESSION_CONFIG: ProgressionConfig = {
  tiers: [
    { ranks: ['Base'], gate: 1 },
    { ranks: ['Beginner'], gate: 5, promotion: { startLevel: 1, gateChance: 0.85, guaranteedLevel: 7 } },
    { ranks: ['Speciality'], gate: 20, promotion: { startLevel: 5, gateChance: 0.85, guaranteedLevel: 22 } },
    { ranks: ['Advanced'], gate: 35, promotion: { startLevel: 20, gateChance: 0.85, guaranteedLevel: 37 } },
    { ranks: ['Master'], gate: 45, promotion: { startLevel: 35, gateChance: 0.85, guaranteedLevel: 47 } },
    { ranks: ['Divine'], gate: 60, promotion: { startLevel: 45, gateChance: 0.85, guaranteedLevel: 62 } },
  ],
  promotionDefaults: { initialChance: 0.01, gateChance: 0.85, guaranteedDelay: 2, exponent: 4 },
  divineReclassChance: 0.05,
  reclass: { lateralChance: 0.02, lowerChance: 0.001, cooldown: 3 },
  changeChances: [
    { minimumLevels: 0, chance: 0 }, { minimumLevels: 3, chance: 0.05 },
    { minimumLevels: 6, chance: 0.1 }, { minimumLevels: 10, chance: 0.2 },
    { minimumLevels: 15, chance: 0.3 }, { minimumLevels: 20, chance: 0.4 },
  ],
  tierUnlockBonus: 0.25, tierUnlockBonusDecay: 0.05,
  tierPreference: { stepMultiplier: 0.8, decayWindow: 60, minimumWeight: 0.005 },
  earlyTiers: { minimumWeight: 0.0001, downgradeMultiplier: 0.0001, exponent: 4 },
  maxLevel: 99, bondLevel: 5,
  weights: { masteryBoon: 1.15, masteryBane: 0.8, weaponContinuity: 1.75, roleContinuity: 1.25 },
  movementAffinity: { boon: 4, bane: 0.25, dualOrniusMultiplier: 1.5, armorBoon: 3, armorBane: 0.4 },
  growthAffinity: { strength: 2, stats: ['str', 'mag', 'spd', 'dex', 'def', 'res'] },
  archetypes: {
    traditionalist: { probability: 0.35, affinity: 1.8, continuity: 1, statFit: 0 },
    specialist: { probability: 0.25, affinity: 1, continuity: 2, statFit: 0 },
    opportunist: { probability: 0.2, affinity: 1, continuity: 1, statFit: 0.8 },
    adventurer: { probability: 0.15, affinity: 0.6, continuity: 0.2, statFit: 0 },
    wildcard: { probability: 0.05, affinity: 0.05, continuity: 0.05, statFit: 0 },
  },
  roles: {
    physical: { str: 0.35, spd: 0.25, dex: 0.2, def: 0.15, hp: 0.05 },
    magical: { mag: 0.4, res: 0.2, spd: 0.2, dex: 0.1, hp: 0.1 },
    hybrid: { str: 0.2, mag: 0.2, spd: 0.25, dex: 0.2, res: 0.1, hp: 0.05 },
  },
  statFitLimit: 3,
  candidateRoleInfluence: 0.5,
};

export function tierIndex(unitClass: UnitClass, config = DEFAULT_PROGRESSION_CONFIG): number {
  return config.tiers.findIndex((tier) => tier.ranks.includes(unitClass.rank));
}

export function classChangeProbability(
  level: number, levelsInClass: number, config = DEFAULT_PROGRESSION_CONFIG,
  unlockGates: readonly number[] = config.tiers.slice(1).map((tier) => tier.gate),
): number {
  const beginnerGate = config.tiers.find((tier) => tier.ranks.includes('Beginner'))?.gate ?? 5;
  if (level < beginnerGate) return 0;
  const base = config.changeChances.reduce((chance, threshold) =>
    levelsInClass >= threshold.minimumLevels ? threshold.chance : chance, 0);
  const bonus = unlockGates.reduce((highest, gate) => level >= gate
    ? Math.max(highest, config.tierUnlockBonus - config.tierUnlockBonusDecay * (level - gate)) : highest, 0);
  return Math.max(0, Math.min(1, base + bonus));
}

export function eligibleClasses(
  unit: Unit, classes: readonly UnitClass[], level: number, tier: number,
  canUseClass: (unit: Unit, candidate: UnitClass) => boolean,
  _unlockLevel: (candidate: UnitClass) => number,
  config = DEFAULT_PROGRESSION_CONFIG,
): UnitClass[] {
  return classes.filter((candidate) => candidate.rank !== 'Base' && tierIndex(candidate, config) === tier
    && canUseClass(unit, candidate));
}

export function expectedTier(level: number, config = DEFAULT_PROGRESSION_CONFIG): number {
  return config.tiers.reduce((found, tier, index) => tier.gate <= level ? index : found, 0);
}

function exponentialProgress(progress: number, exponent: number): number {
  const bounded = Math.max(0, Math.min(1, progress));
  return exponent > 0 ? Math.expm1(exponent * bounded) / Math.expm1(exponent) : bounded;
}

export function promotionWindow(tier: number, config = DEFAULT_PROGRESSION_CONFIG): PromotionWindow {
  const target = config.tiers[tier];
  return {
    startLevel: config.tiers[tier - 1]?.gate ?? 1,
    initialChance: config.promotionDefaults.initialChance,
    gateChance: config.promotionDefaults.gateChance,
    guaranteedLevel: target.gate + config.promotionDefaults.guaranteedDelay,
    exponent: config.promotionDefaults.exponent,
    ...target.promotion,
  };
}

export function promotionProbability(level: number, tier: number, config = DEFAULT_PROGRESSION_CONFIG, stageStartedLevel = 1): number {
  if (tier <= 0 || tier >= config.tiers.length) return 0;
  const window = promotionWindow(tier, config);
  const gate = config.tiers[tier].gate;
  const start = Math.min(gate, Math.max(window.startLevel, stageStartedLevel));
  if (level < start) return 0;
  if (level >= window.guaranteedLevel) return 1;
  if (level >= gate) {
    return window.gateChance + (1 - window.gateChance)
      * exponentialProgress((level - gate) / Math.max(1, window.guaranteedLevel - gate), window.exponent);
  }
  return window.initialChance + (window.gateChance - window.initialChance)
    * exponentialProgress((level - start) / Math.max(1, gate - start), window.exponent);
}

export function progressionChangeProbability(level: number, _tenure: number, currentTier: number, availableTiers: readonly number[], config = DEFAULT_PROGRESSION_CONFIG): number {
  const next = availableTiers.find((tier) => tier > Math.max(0, currentTier));
  return next === undefined ? 0 : promotionProbability(level, next, config);
}

export function tierSelectionWeight(candidate: UnitClass, level: number, highestAvailableTier: number, config = DEFAULT_PROGRESSION_CONFIG,
  currentTier = 0, earlyPromotionTier = 0): number {
  const tier = tierIndex(candidate, config);
  if (tier <= 0 || tier > highestAvailableTier) return 0;
  const target = Math.max(1, Math.min(highestAvailableTier, expectedTier(level, config)));
  const earlyProtection = Math.max(earlyPromotionTier, currentTier > target ? currentTier : 0);
  const downgrade = tier < earlyProtection ? config.earlyTiers.downgradeMultiplier : 1;
  if (tier > target) {
    const gate = config.tiers[tier].gate;
    const previousGate = config.tiers[tier - 1].gate;
    const progress = (level - previousGate) / Math.max(1, gate - previousGate);
    return downgrade * (config.earlyTiers.minimumWeight
      + (1 - config.earlyTiers.minimumWeight) * exponentialProgress(progress, config.earlyTiers.exponent));
  }
  if (tier === target) return downgrade;
  const nextGate = config.tiers[tier + 1].gate;
  const elapsed = Math.max(0, level - nextGate);
  const preference = config.tierPreference;
  return downgrade * Math.max(preference.minimumWeight, Math.pow(preference.stepMultiplier, target - tier)
    * Math.exp(-elapsed / Math.max(1, preference.decayWindow)));
}

export function classProficiencies(unitClass: UnitClass): SkillKey[] {
  return SKILL_KEYS.filter((skill) => unitClass.skills[skill] || unitClass.skillExpBonus[skill] > 0)
    .sort((first, second) => unitClass.skillExpBonus[second] - unitClass.skillExpBonus[first]
      || Number(WEAPON_KEYS.includes(second as typeof WEAPON_KEYS[number])) - Number(WEAPON_KEYS.includes(first as typeof WEAPON_KEYS[number])));
}

export function classWeapons(unitClass: UnitClass): SkillKey[] {
  return WEAPON_KEYS.filter((skill) => unitClass.skills[skill] || unitClass.skillExpBonus[skill] > 0);
}

export function classRole(unitClass: UnitClass): 'physical' | 'magical' | 'hybrid' {
  const weapons = classWeapons(unitClass);
  const strength = (skills: readonly SkillKey[]) => Math.max(0, ...skills.filter((skill) => weapons.includes(skill)).map((skill) => 1 + unitClass.skillExpBonus[skill]));
  const physical = strength(WEAPON_KEYS.filter((skill) => skill !== 'blackMagic' && skill !== 'whiteMagic'));
  const magical = strength(['blackMagic', 'whiteMagic']);
  return physical === magical ? 'hybrid' : physical > magical ? 'physical' : 'magical';
}

export function masteryAffinity(unit: Unit, candidate: UnitClass, config = DEFAULT_PROGRESSION_CONFIG): number {
  return SKILL_KEYS.reduce((weight, skill) => {
    const modifier = unit.skillPreference[skill] === 'good' ? config.weights.masteryBoon
      : unit.skillPreference[skill] === 'bad' ? config.weights.masteryBane : 1;
    return weight * Math.pow(modifier, Math.max(0, candidate.skillExpBonus[skill]));
  }, 1);
}

export function movementAffinity(unit: Unit, candidate: UnitClass, mountType: MountType, config = DEFAULT_PROGRESSION_CONFIG): number {
  const modifiers = config.movementAffinity;
  const preference = (skill: SkillKey, boon = modifiers.boon, bane = modifiers.bane) =>
    unit.skillPreference[skill] === 'good' ? boon : unit.skillPreference[skill] === 'bad' ? bane : 1;
  let weight = mountType === 'Horse' ? preference('riding')
    : mountType === 'Pegasus' || mountType === 'Bau' ? preference('flying')
    : mountType === 'Elephant' ? Math.sqrt(preference('riding')) : 1;
  if (mountType === 'Ornius') {
    weight = Math.sqrt(preference('riding') * preference('flying'));
    if (unit.skillPreference.riding === 'good' && unit.skillPreference.flying === 'good') weight *= modifiers.dualOrniusMultiplier;
  }
  if (candidate.skills.heavyArmor || candidate.skillExpBonus.heavyArmor > 0) {
    weight *= preference('heavyArmor', modifiers.armorBoon, modifiers.armorBane);
  }
  return weight;
}

export function growthAlignment(unit: Unit, candidate: UnitClass, config = DEFAULT_PROGRESSION_CONFIG): number {
  const keys = config.growthAffinity.stats;
  if (!keys.length) return 0;
  const centered = (source: GrowthRates) => {
    const mean = keys.reduce((total, stat) => total + source[stat], 0) / keys.length;
    return keys.map((stat) => source[stat] - mean);
  };
  const personal = centered(unit);
  const intended = centered(candidate);
  const magnitude = Math.sqrt(personal.reduce((total, value) => total + value ** 2, 0)
    * intended.reduce((total, value) => total + value ** 2, 0));
  if (magnitude < 1e-8) return 0;
  return Math.max(-1, Math.min(1, personal.reduce((total, value, index) => total + value * intended[index], 0) / magnitude));
}

export function classWeight(
  unit: Unit, candidate: UnitClass, current: UnitClass | null, archetype: ProgressionArchetype,
  stats: GrowthRates, summaries: Readonly<Record<StatKey, DistributionSummary>> | null = null,
  config = DEFAULT_PROGRESSION_CONFIG,
  mountType: MountType = (classMountTypes as Record<string, MountType>)[candidate.name] ?? 'None',
): number {
  const affinity = masteryAffinity(unit, candidate, config) * movementAffinity(unit, candidate, mountType, config);
  const continuity = current
    ? (classWeapons(current).some((skill) => classWeapons(candidate).includes(skill)) ? config.weights.weaponContinuity : 1)
      * (classRole(current) === classRole(candidate) ? config.weights.roleContinuity : 1)
    : 1;
  const behavior = config.archetypes[archetype];
  const roleWeights = classIntentWeights(candidate, config);
  const fit = summaries ? STAT_KEYS.reduce((total, stat) => {
    const sd = summaries[stat].sd;
    const z = sd > 1e-8 ? (stats[stat] - summaries[stat].mean) / sd : 0;
    return total + (roleWeights[stat] ?? 0) * Math.max(-config.statFitLimit, Math.min(config.statFitLimit, z));
  }, 0) : 0;
  const growthFit = config.growthAffinity.strength * growthAlignment(unit, candidate, config);
  return Math.pow(affinity, behavior.affinity) * Math.pow(continuity, behavior.continuity)
    * Math.exp(behavior.statFit * fit + behavior.affinity * growthFit);
}

export function classIntentWeights(candidate: UnitClass, config = DEFAULT_PROGRESSION_CONFIG): GrowthRates {
  const baseline = config.roles[classRole(candidate)];
  const signals = Object.fromEntries(STAT_KEYS.map((stat) => [stat, Math.max(0, candidate[stat]) / 100
    + (Math.max(0, candidate.classFloorStats[stat]) + 2 * Math.max(0, candidate.bonusStats[stat])) / MAX_BASE_STATS[stat]])) as GrowthRates;
  const signalTotal = STAT_KEYS.reduce((total, stat) => total + signals[stat], 0);
  const baselineTotal = STAT_KEYS.reduce((total, stat) => total + (baseline[stat] ?? 0), 0);
  const influence = signalTotal > 0 ? config.candidateRoleInfluence : 0;
  return Object.fromEntries(STAT_KEYS.map((stat) => [stat,
    (1 - influence) * (baseline[stat] ?? 0) / Math.max(1e-8, baselineTotal)
      + influence * signals[stat] / Math.max(1e-8, signalTotal)])) as GrowthRates;
}

export function weightedRandom<T>(items: readonly { item: T; weight: number }[], random: () => number): T | null {
  const usable = items.filter((entry) => Number.isFinite(entry.weight) && entry.weight > 0);
  const total = usable.reduce((sum, entry) => sum + entry.weight, 0);
  if (!usable.length || !Number.isFinite(total)) return null;
  let remaining = random() * total;
  for (const entry of usable) {
    remaining -= entry.weight;
    if (remaining < 0) return entry.item;
  }
  return usable.at(-1)!.item;
}

export function rollArchetype(random: () => number, config = DEFAULT_PROGRESSION_CONFIG): ProgressionArchetype {
  return weightedRandom((Object.keys(config.archetypes) as ProgressionArchetype[])
    .map((item) => ({ item, weight: config.archetypes[item].probability })), random) ?? 'wildcard';
}

export function seededRandom(seed: number): { next: () => number; state: () => number } {
  let state = seed >>> 0;
  return {
    next: () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    },
    state: () => state,
  };
}

export interface ProgressionContext {
  classes: readonly UnitClass[];
  mounts: readonly Mount[];
  canUseClass: (unit: Unit, candidate: UnitClass) => boolean;
  unlockLevel: (candidate: UnitClass) => number;
  mountTypeOfClass: (name: string) => MountType;
  growthUnit: (unit: Unit) => Unit;
}

export interface ProgressionState {
  version: 1;
  archetype: ProgressionArchetype;
  level: number;
  stats: GrowthRates;
  classId: number | null;
  mountId: number | null;
  bondLevel?: number | null;
  lastChangeLevel: number;
  visitedClassIds: number[];
  progressionRng: number;
  growthRng: number;
  allowClassChanges: boolean;
  earlyPromotionTier?: number;
  lastPromotionLevel?: number;
  distributions: Record<StatKey, StatDistribution>;
  modifiers: GrowthRates;
}

export interface ProgressionLevel {
  state: ProgressionState;
  growth: GrowthRates;
  gains: GrowthRates;
  transitionGains: GrowthRates;
  floors: GrowthRates | null;
  activeClassId: number | null;
  activeMountId: number | null;
  change: { kind: 'promotion' | 'lateral' | 'lower'; fromId: number | null; toId: number } | null;
}

export function applyClassTransition(
  stats: GrowthRates, distributions: Record<StatKey, StatDistribution>, unitClass: UnitClass | null,
  mount: Mount | null, firstVisit: boolean, config = DEFAULT_PROGRESSION_CONFIG, bondLevel = config.bondLevel,
): { stats: GrowthRates; distributions: Record<StatKey, StatDistribution>; modifiers: GrowthRates; floors: GrowthRates | null } {
  const floors = firstVisit && unitClass ? toGrowth(unitClass.classFloorStats) : null;
  const result = { ...stats };
  const projected = { ...distributions };
  for (const stat of STAT_KEYS) {
    if (floors) {
      result[stat] = applyFloor(pointDistribution(result[stat]), floors[stat]).min;
      projected[stat] = applyCeiling(applyFloor(projected[stat], floors[stat]), MAX_BASE_STATS[stat]);
    }
  }
  const assigned = assignedStatBonus(unitClass, mount, bondLevel, null);
  return { stats: capBaseStats(result), distributions: projected, floors,
    modifiers: sumGrowth(toGrowth(unitClass?.bonusStats), Object.fromEntries(
      STAT_KEYS.map((stat) => [stat, Math.min(MAX_EXTRA_BONUS, assigned[stat])]),
    ) as GrowthRates) };
}

function chooseMount(unitClass: UnitClass | null, context: ProgressionContext, random: () => number): Mount | null {
  if (!unitClass) return null;
  const type = context.mountTypeOfClass(unitClass.name);
  if (type === 'None') return null;
  return weightedRandom(context.mounts.filter((mount) => mount.type === type && hasBondLevels(mount))
    .map((item) => ({ item, weight: 1 })), random);
}

export function createProgression(
  unit: Unit, seed: number, context: ProgressionContext, config = DEFAULT_PROGRESSION_CONFIG,
  start: { level?: number; stats?: GrowthRates; unitClass?: UnitClass | null; mount?: Mount | null; bondLevel?: number | null; archetype?: ProgressionArchetype; allowClassChanges?: boolean } = {},
): ProgressionState {
  const random = seededRandom(seed ^ 0x9e3779b9);
  const allowed = context.classes.filter((candidate) => context.canUseClass(unit, candidate));
  const unitClass = start.unitClass !== undefined ? start.unitClass
    : allowed.find((candidate) => candidate.rank === 'Base') ?? allowed[0] ?? null;
  const archetype = start.archetype ?? rollArchetype(random.next, config);
  const mount = start.mount !== undefined ? start.mount : chooseMount(unitClass, context, random.next);
  const stats = capBaseStats({ ...(start.stats ?? baseStatsOf(unit.name) ?? toGrowth(unit)) });
  const distributions = Object.fromEntries(STAT_KEYS.map((stat) => [stat, pointDistribution(stats[stat])])) as Record<StatKey, StatDistribution>;
  const bondLevel = mount ? start.bondLevel ?? config.bondLevel : null;
  const transition = applyClassTransition(stats, distributions, unitClass, mount, start.stats === undefined, config, bondLevel ?? config.bondLevel);
  const level = start.level ?? 1;
  return { version: 1, archetype, level, stats: transition.stats, distributions: transition.distributions,
    modifiers: transition.modifiers, classId: unitClass?.id ?? null, mountId: mount?.id ?? null, bondLevel,
    lastChangeLevel: level, lastPromotionLevel: level, visitedClassIds: unitClass ? [unitClass.id] : [], progressionRng: random.state(),
    growthRng: (seed ^ 0x85ebca6b) >>> 0, allowClassChanges: start.allowClassChanges ?? true,
    earlyPromotionTier: unitClass && tierIndex(unitClass, config) > expectedTier(level, config) ? tierIndex(unitClass, config) : 0 };
}

export function levelProgression(unit: Unit, previous: ProgressionState, context: ProgressionContext, config = DEFAULT_PROGRESSION_CONFIG): ProgressionLevel | null {
  if (previous.level >= config.maxLevel) return null;
  const level = previous.level + 1;
  const current = context.classes.find((candidate) => candidate.id === previous.classId) ?? null;
  const currentMount = context.mounts.find((mount) => mount.id === previous.mountId) ?? null;
  const growthRandom = seededRandom(previous.growthRng);
  const progressionRandom = seededRandom(previous.progressionRng);
  const growthUnit = context.growthUnit(unit);
  const growth = current ? levelUpGrowth(growthUnit, current, previous.level, currentMount, previous.bondLevel ?? config.bondLevel) : toGrowth(growthUnit);
  const chances = levelUpChances(growth);
  const stats = { ...previous.stats };
  const distributions = { ...previous.distributions };
  for (const stat of STAT_KEYS) {
    const chance = chances[stat];
    const roll = growthRandom.next();
    stats[stat] += chance.sure + (roll < chance.chance ? 1 : 0);
    stats[stat] = Math.min(MAX_BASE_STATS[stat], stats[stat]);
    distributions[stat] = applyCeiling(addLevelUp(distributions[stat], chance), MAX_BASE_STATS[stat]);
  }
  const gains = Object.fromEntries(STAT_KEYS.map((stat) => [stat, stats[stat] - previous.stats[stat]])) as GrowthRates;
  const currentTier = current ? tierIndex(current, config) : 0;
  const summaries = Object.fromEntries(STAT_KEYS.map((stat) => [stat, summarize(distributions[stat])])) as Record<StatKey, DistributionSummary>;
  const available = config.tiers.flatMap((_, index) => eligibleClasses(unit, context.classes, level, index,
    context.canUseClass, context.unlockLevel, config));
  const highestAvailableTier = Math.max(0, ...available.map((candidate) => tierIndex(candidate, config)));
  const pool = available.filter((candidate) => candidate.id !== previous.classId);
  const select = (pool: UnitClass[]) => weightedRandom(pool.map((item) => ({ item,
    weight: classWeight(growthUnit, item, current, previous.archetype, stats, summaries, config, context.mountTypeOfClass(item.name))
      * tierSelectionWeight(item, level, highestAvailableTier, config, currentTier, previous.earlyPromotionTier ?? 0) })), progressionRandom.next);
  let selected: UnitClass | null = null;
  let kind: 'promotion' | 'lateral' | 'lower' = 'promotion';

  if (previous.allowClassChanges) {
    const availableTiers = config.tiers.flatMap((_, index) => available.some((candidate) => tierIndex(candidate, config) === index) ? [index] : []);
    const nextTier = availableTiers.find((tier) => tier > currentTier);
    const promotionPool = pool.filter((candidate) => tierIndex(candidate, config) === nextTier);
    const probability = nextTier === undefined ? 0
      : promotionProbability(level, nextTier, config, previous.lastPromotionLevel ?? 1);
    if (promotionRandomRoll(progressionRandom.next, probability) && promotionPool.length) {
      selected = select(promotionPool);
    }
    if (!selected) {
      const divine = current?.rank === 'Divine';
      const cooledDown = level - previous.lastChangeLevel >= config.reclass.cooldown;
      if (divine || cooledDown) {
        const lateralPool = pool.filter((candidate) => tierIndex(candidate, config) === currentTier);
        const lateralChance = divine ? config.divineReclassChance : config.reclass.lateralChance;
        if (progressionRandom.next() < lateralChance && lateralPool.length) {
          selected = select(lateralPool);
          kind = 'lateral';
        }
        if (!selected && cooledDown) {
          const lowerPool = pool.filter((candidate) => tierIndex(candidate, config) < currentTier);
          const protectedTier = Math.max(previous.earlyPromotionTier ?? 0, currentTier > expectedTier(level, config) ? currentTier : 0);
          const lowerChance = config.reclass.lowerChance * (protectedTier > 0 ? config.earlyTiers.downgradeMultiplier : 1);
          if (progressionRandom.next() < lowerChance && lowerPool.length) {
            selected = select(lowerPool);
            kind = 'lower';
          }
        }
      }
    }
  }

  const mount = selected ? chooseMount(selected, context, progressionRandom.next) : currentMount;
  const nextClass = selected ?? current;
  const bondLevel = mount ? selected ? config.bondLevel : previous.bondLevel ?? config.bondLevel : null;
  const transition = applyClassTransition(stats, distributions, nextClass, mount,
    selected !== null && !previous.visitedClassIds.includes(selected.id), config, bondLevel ?? config.bondLevel);
  const transitionGains = Object.fromEntries(STAT_KEYS.map((stat) => [stat, transition.stats[stat] - stats[stat]])) as GrowthRates;
  const state: ProgressionState = { ...previous, level, stats: transition.stats, distributions: transition.distributions,
    modifiers: transition.modifiers, classId: nextClass?.id ?? null, mountId: mount?.id ?? null, bondLevel,
    lastChangeLevel: selected ? level : previous.lastChangeLevel,
    lastPromotionLevel: selected && kind === 'promotion' ? level : previous.lastPromotionLevel,
    earlyPromotionTier: Math.max(previous.earlyPromotionTier ?? 0,
      selected && tierIndex(selected, config) > expectedTier(level, config) ? tierIndex(selected, config) : 0),
    visitedClassIds: selected && !previous.visitedClassIds.includes(selected.id) ? [...previous.visitedClassIds, selected.id] : [...previous.visitedClassIds],
    progressionRng: progressionRandom.state(), growthRng: growthRandom.state() };
  return { state, growth, gains, transitionGains, floors: transition.floors,
    activeClassId: previous.classId, activeMountId: previous.mountId,
    change: selected ? { kind, fromId: previous.classId, toId: selected.id } : null };
}

export function advanceProgression(unit: Unit, start: ProgressionState, targetLevel: number, context: ProgressionContext, config = DEFAULT_PROGRESSION_CONFIG): { state: ProgressionState; levels: ProgressionLevel[] } {
  if (!Number.isInteger(targetLevel) || targetLevel < 1) throw new Error('Progression target must be a positive integer.');
  const levels: ProgressionLevel[] = [];
  let state = start;
  while (state.level < Math.min(targetLevel, config.maxLevel)) {
    const result = levelProgression(unit, state, context, config);
    if (!result) break;
    levels.push(result);
    state = result.state;
  }
  return { state, levels };
}

function promotionRandomRoll(random: () => number, probability: number): boolean {
  return probability > 0 && random() < probability;
}