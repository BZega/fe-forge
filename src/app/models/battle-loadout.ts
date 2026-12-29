import unitData from '../data/units.json';
import unitSkillData from '../data/unit-skill-abilities.json';
import combatArts from '../data/combat-arts.json';
import skillAbilities from '../data/skill-abilities.json';
import classAbilities from '../data/class-abilities.json';
import personalLevelAbilities from '../data/personal-level-abilities.json';
import { abilityFamily } from './ability-family';
import { Item, equippedItems, equipmentSlot, isAttackMagic, isUniversalSpell, ITEMS } from './equipment';
import { capBaseStats, characterKey, ClassAbility, GrowthRates, meetsSkillRank, SKILL_KEYS, SKILL_LABELS, SkillKey, SkillRanks, STAT_KEYS, sumGrowth, UnitClass } from './growth.models';

export interface LearnedEntry { name: string; rank: string | null; unlockLevel: number | null }
export interface LearnedOption { name: string; description: string; skill?: SkillKey; rank?: string | null; category?: string }
export interface LearnedMagic extends LearnedOption { item: Item; attack: boolean; usable: boolean }
type RawUnit = { name: string } & Record<string, unknown>;

const allUnits = unitData as RawUnit[];
const skillUnits = unitSkillData as RawUnit[];
const classDefinitions = classAbilities as ClassAbility[];
const skillCatalog = skillAbilities as { name: string; description: string; isCombatArt: boolean }[];
const artCatalog = combatArts as { name: string; description: string; category: string }[];
const weaponArtSkills: Readonly<Record<string, SkillKey>> = {
  Swords: 'sword', Spears: 'spear', Axes: 'axe', Bows: 'bow', Gauntlets: 'gauntlet',
};
const normalize = (name: string) => name.replace(/[’‘]/g, "'").replace(/Ζ/g, 'Z').toLowerCase();
const byName = <T extends { name: string }>(entries: readonly T[], name: string) =>
  entries.find((entry) => normalize(entry.name) === normalize(name));

function personalLearnset(unitName: string) {
  const unit = personalLevelAbilities.find((entry) => entry.name === unitName)
    ?? personalLevelAbilities.find((entry) => characterKey(entry.name) === characterKey(unitName));
  return unit?.abilities ?? [];
}

export function personalAbilitiesAt(unitName: string, level: number): LearnedOption[] {
  const families = new Map<string, LearnedOption>();
  for (const ability of personalLearnset(unitName)) {
    if (ability.level <= level) {
      families.set(abilityFamily(ability.name).key, { ...ability, category: 'Personal' });
    }
  }
  return [...families.values()];
}

export function upgradePersonalAbilities(unitName: string, names: readonly string[], level: number): string[] {
  const available = personalAbilitiesAt(unitName, level);
  return [...new Set(names.map((name) => available.find((ability) =>
    abilityFamily(ability.name).key === abilityFamily(name).key)?.name ?? name))];
}

export function isWeaponCombatArt(name: string): boolean {
  return weaponCombatArtSkill(byName(artCatalog, name)?.category) !== null;
}

export function weaponCombatArtSkill(category: string | undefined): SkillKey | null {
  return category ? weaponArtSkills[category] ?? null : null;
}

function skillEntries(unitName: string, ranked: boolean): { skill: SkillKey; entry: LearnedEntry }[] {
  const units = ranked ? skillUnits : allUnits;
  const unit = units.find((candidate) => candidate.name === unitName)
    ?? units.find((candidate) => characterKey(candidate.name) === characterKey(unitName));
  if (!unit) return [];
  return SKILL_KEYS.flatMap((skill) => {
    const entries = unit[`${skill}Ability`];
    return Array.isArray(entries) ? (entries as LearnedEntry[]).map((entry) => ({ skill, entry })) : [];
  });
}

export function characterLearnset(unitName: string, level: number, ranks?: SkillRanks): { skill: SkillKey; entry: LearnedEntry }[] {
  return skillEntries(unitName, !!ranks).filter(({ skill, entry }) =>
    (entry.unlockLevel === null || entry.unlockLevel <= level)
    && (!ranks || meetsSkillRank(ranks[skill] ?? 'E', entry.rank)));
}

export function skillEntryAvailable(unitName: string, name: string, level: number, ranks: SkillRanks): boolean {
  const personal = personalLearnset(unitName).filter((entry) => normalize(entry.name) === normalize(name));
  if (personal.length) return personal.some((entry) => entry.level <= level);
  const matches = ({ entry }: { entry: LearnedEntry }) => normalize(entry.name) === normalize(name);
  return !skillEntries(unitName, true).some(matches)
    || characterLearnset(unitName, level, ranks).some(matches);
}

export function classFromName(name: string, classes: readonly UnitClass[]): UnitClass | null {
  return classes.find((candidate) => candidate.name === name)
    ?? (['Commoner', 'Noble', 'God'].includes(name) ? classes.find((candidate) => candidate.rank === 'Base') : undefined)
    ?? null;
}

export function classHistory(classes: readonly UnitClass[], history: readonly { className: string }[], current: string): UnitClass[] {
  return [...new Map([...history.map((step) => classFromName(step.className, classes)), classFromName(current, classes)]
    .filter((entry): entry is UnitClass => !!entry).map((entry) => [entry.id, entry])).values()];
}

export function classAbilitiesFor(unitClass: UnitClass | null): ClassAbility[] {
  return unitClass ? unitClass.classAbilities.flatMap((id) => {
    const ability = classDefinitions.find((entry) => entry.id === id);
    return ability ? [ability] : [];
  }) : [];
}

export function combatArtLimit(unitClass: UnitClass | null): number {
  return 3 + classAbilitiesFor(unitClass).reduce((max, ability) => {
    const match = /^Combat Arts?\s*\+(\d+)$/i.exec(ability.name);
    return Math.max(max, match ? Number(match[1]) : 0);
  }, 0);
}

export function learnedOptions(unitName: string, level: number, classes: readonly UnitClass[], kind: 'arts' | 'abilities', ranks?: SkillRanks): LearnedOption[] {
  const result = new Map<string, LearnedOption>();
  const arts = kind === 'arts';
  const catalog: readonly { name: string; description: string; category?: string }[] = arts
    ? artCatalog : skillCatalog.filter((entry) => !entry.isCombatArt);
  for (const { skill, entry } of characterLearnset(unitName, level, ranks)) {
    const definition = byName(catalog, entry.name);
    if (definition) result.set(normalize(definition.name), { name: definition.name, description: definition.description,
      skill, rank: entry.rank, ...(arts ? { category: definition.category } : {}) });
  }
  for (const unitClass of classes) {
    for (const id of arts ? [...unitClass.classAbilities, ...unitClass.masterAbilities] : unitClass.masterAbilities) {
      const ability = classDefinitions.find((candidate) => candidate.id === id);
      if (!ability || ability.isCombatArt !== arts) continue;
      const definition = arts ? byName(artCatalog, ability.name) : byName(skillCatalog, ability.name);
      const name = definition?.name ?? ability.name;
      result.set(normalize(name), { name, description: definition?.description ?? ability.description,
        ...(arts ? { category: (definition as { category?: string } | undefined)?.category ?? 'Class' } : {}) });
    }
  }
  if (!arts) {
    for (const ability of personalAbilitiesAt(unitName, level)) result.set(normalize(ability.name), ability);
  }
  return [...result.values()].sort((first, second) => first.name.localeCompare(second.name));
}

export function upgradeSkillAbilities(unitName: string, names: readonly string[], ranks: SkillRanks): string[] {
  const available = learnedOptions(unitName, Infinity, [], 'abilities', ranks).filter((option) => option.category !== 'Personal');
  return [...new Set(names.map((name) => {
    const family = abilityFamily(name);
    return available.filter((option) => abilityFamily(option.name).key === family.key)
      .reduce((current, option) => abilityFamily(option.name).order > abilityFamily(current).order
        ? option.name : current, name);
  }))];
}

export function learnedMagic(unitName: string, level: number, unitClass: UnitClass | null, ranks?: SkillRanks): LearnedMagic[] {
  const result = new Map<string, LearnedMagic>();
  for (const { skill, entry } of characterLearnset(unitName, level, ranks)) {
    if (skill !== 'blackMagic' && skill !== 'whiteMagic') continue;
    const item = ITEMS.find((candidate) => normalize(candidate.Name) === normalize(entry.name)
      && candidate.WeaponType.toLowerCase() === (skill === 'blackMagic' ? 'black magic' : 'white magic'));
    if (!item) continue;
    const attack = isAttackMagic(item);
    result.set(normalize(item.Name), { name: item.Name, description: item.Description, skill,
      rank: entry.rank, item, attack, usable: !!unitClass?.skills[skill] });
  }
  return [...result.values()].sort((first, second) => first.name.localeCompare(second.name));
}

export function itemSkill(item: Item): SkillKey | null {
  return ({ sword: 'sword', spear: 'spear', axe: 'axe', bow: 'bow', gauntlet: 'gauntlet', gauntlets: 'gauntlet',
    'black magic': 'blackMagic', 'white magic': 'whiteMagic' } as Record<string, SkillKey>)[item.WeaponType.toLowerCase()] ?? null;
}

export function itemRankRequirement(item: Item, ranks: SkillRanks): string | null {
  for (const requirement of item.Skills) {
    if (!requirement.SkillType && requirement.SkillRank === '--') continue;
    const skill = SKILL_KEYS.find((key) => SKILL_LABELS[key] === requirement.SkillType
      || (key === 'gauntlet' && requirement.SkillType === 'Gauntlets'));
    if (!skill || !meetsSkillRank(ranks[skill] ?? 'E', requirement.SkillRank)) {
      return `Requires ${requirement.SkillType} rank ${requirement.SkillRank}.`;
    }
  }
  return null;
}

export function canEquipItem(item: Item, unitClass: UnitClass | null, ranks?: SkillRanks): boolean {
  if (ranks && itemRankRequirement(item, ranks)) return false;
  if (equipmentSlot(item) !== 'Weapon' || isUniversalSpell(item)) return true;
  const skill = itemSkill(item);
  return !!skill && !!unitClass?.skills[skill];
}

export function statTotals(base: GrowthRates, bonus: GrowthRates): GrowthRates {
  const total = sumGrowth(capBaseStats(base), bonus);
  for (const stat of STAT_KEYS) total[stat] = Math.max(0, total[stat]);
  return total;
}

export function battleAbilityDescriptions(names: readonly string[]): { description: string; allowAttack: boolean }[] {
  return names.flatMap((name) => {
    const ability = byName(skillCatalog, name) ?? byName(classDefinitions, name)
      ?? byName(personalLevelAbilities.flatMap((unit) => unit.abilities), name);
    return ability ? [{ description: ability.description,
      allowAttack: /^(?:Swordfaire|Spearfaire|Axefaire|Bowfaire|Fistfaire|Black-Magic Mastery|White-Magic Mastery)$/i.test(ability.name) }] : [];
  });
}

export function battleCombatStats(stats: GrowthRates, equipment: readonly string[], abilities: readonly { description: string; excludeBuild?: boolean; allowAttack?: boolean }[],
  unitClass: UnitClass | null, baseBuild: number, includeItemAvoid = true) {
  const items = equippedItems(equipment);
  const weapon = items.find((item) => equipmentSlot(item) === 'Weapon');
  const type = weapon?.WeaponType.toLowerCase() ?? '';
  const mystical = type === 'black magic' || type === 'white magic'
    || /\btreated as a magic(?:al)? attack\b/i.test(weapon?.Description ?? '');
  const bonuses = { bld: 0, prt: 0, rsl: 0, shld: 0, hit: 0, avo: 0, ddg: 0, crit: 0, atk: 0, as: 0 };
  for (const ability of abilities) {
    let description = ability.description.trim();
    const restriction = /^\[(Infantry|Armored|Cavalry|Flying)\]\s*/i.exec(description);
    if (restriction) {
      const skill = ({ infantry: 'infantry', armored: 'heavyArmor', cavalry: 'riding', flying: 'flying' } as const)
        [restriction[1].toLowerCase() as 'infantry' | 'armored' | 'cavalry' | 'flying'];
      if (!unitClass?.skills[skill]) continue;
      description = description.slice(restriction[0].length);
    }
    const weaponCondition = /^When (?:unit is )?e?equipped with (?:a |an )?([^,]+),\s*/i.exec(description);
    if (weaponCondition) {
      const matches = weaponCondition[1].toLowerCase().split(/\s+or\s+/).some((expected) =>
        expected === type || (expected === 'magic' && (type === 'black magic' || type === 'white magic')));
      if (!matches) continue;
      description = description.slice(weaponCondition[0].length);
    }
    const passive = /^Grants\s+((?:(?:Bld|Prt|Rsl|Shld|Avo|Ddg|Hit|Crit|Atk|AS)(?:\/(?:Bld|Prt|Rsl|Shld|Avo|Ddg|Hit|Crit|Atk|AS))*\s*\+\d+)(?:\s+and\s+Atk\+\d+)?)(?:\.|$)/i.exec(description);
    if (!passive) continue;
    for (const match of passive[1].matchAll(/([\w/]+)\s*\+(\d+)/g)) {
      for (const key of match[1].toLowerCase().split('/')) {
        if (key === 'bld' && ability.excludeBuild) continue;
        if (key === 'atk' && !ability.allowAttack) continue;
        if (key in bonuses) bonuses[key as keyof typeof bonuses] += Number(match[2]);
      }
    }
  }
  const numberOf = (value: number | string | undefined) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const weight = items.reduce((sum, item) => sum + numberOf(item.Wt), 0);
  const build = baseBuild + bonuses.bld;
  const attackSpeed = Math.max(0, stats.spd - Math.max(0, weight - build) + bonuses.as);
  const accuracy = Math.floor((stats.dex + stats.lck) / 2);
  return {
    mystical, armed: !!weapon, build, weight, attack: weapon ? (mystical ? stats.mag : stats.str) + numberOf(weapon.Mt) + bonuses.atk : null,
    prt: stats.def + bonuses.prt + bonuses.shld, rsl: stats.res + bonuses.rsl + bonuses.shld,
    attackSpeed, hit: weapon ? numberOf(weapon.Hit) + (mystical ? accuracy : stats.dex) + bonuses.hit : null,
    crit: weapon ? numberOf(weapon.Crit) + accuracy + bonuses.crit : null,
    avo: Math.max(0, attackSpeed + bonuses.avo + (includeItemAvoid ? items.reduce((sum, item) => sum + numberOf(item.Avo), 0) : 0)),
    ddg: stats.lck + bonuses.ddg, range: weapon?.Range && weapon.Range !== '--' ? weapon.Range : '--',
    rating: stats.str + stats.mag + stats.dex + stats.spd + stats.def + stats.res + stats.lck + stats.cha,
  };
}