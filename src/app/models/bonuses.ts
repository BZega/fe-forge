import classMountTypes from '../data/class-mount-types.json';
import { RECRUITMENT_FILES } from '../data/recruitment';
import statBoostData from '../data/stat-boost-abilities.json';
import { equippedItems, equipmentWeapon, itemBoosts } from './equipment';
import {
  AbilityBonusStatKey,
  abilityBoosts,
  abilityFamily,
  abilityPickerGroups,
  Battalion,
  characterKey,
  CLASS_LEVEL_CONFIGS,
  GrowthRates,
  isLearned,
  Mount,
  mountBonusAt,
  scaleGrowth,
  STAT_KEYS,
  StatBoostAbility,
  StatKey,
  sumGrowth,
  toGrowth,
  UnitClass,
  WeaponKey,
} from './growth.models';

export const MAX_EXTRA_BONUS = 10;

export function capAssignedModifier(assigned: number, modifier: number): { assigned: number; modifier: number } {
  const appliedAssigned = Math.min(assigned, MAX_EXTRA_BONUS - Math.min(0, modifier));
  return { assigned: appliedAssigned, modifier: Math.min(modifier, MAX_EXTRA_BONUS - appliedAssigned) };
}

export function assignedStatBonus(unitClass: UnitClass | null, mount: Mount | null, bondLevel: number | null, battalion: Battalion | null): GrowthRates {
  const multiplier = unitClass ? CLASS_LEVEL_CONFIGS[unitClass.name]?.mountMultiplier ?? 1 : 1;
  return sumGrowth(
    scaleGrowth(mountBonusAt(mount, bondLevel), multiplier),
    toGrowth(unitClass && !isMountedClass(unitClass.name) ? battalion : null),
  );
}

type StatBoosts = Partial<Record<StatKey, number>>;

const BLAZE_BONUSES: Readonly<Record<string, StatBoosts>> = {
  Anatolia: { dex: 10 },
  Bertrand: { str: 5 },
  Cai: { mag: 3 },
  Dietrich: { dex: 5 },
  Eshmel: { dex: 10 },
  Leda: { res: 5 },
  Orchel: { def: 5 },
  Talimun: { mag: 3 },
  Theodora: { str: 6 },
};

type RecruitmentBlaze = {
  UnitId: string;
  BlazeBonuses?: Record<string, number> | null;
  Blaze?: { Source?: { StatBonus?: { StatType: string; Bonus: number } | null } | null } | null;
};

export function blazeBonusOf(unitName: string): GrowthRates {
  const key = characterKey(unitName);
  const file = (RECRUITMENT_FILES as RecruitmentBlaze[]).find((file) => file.UnitId === key);
  const listed = file?.BlazeBonuses;
  const source = file?.Blaze?.Source?.StatBonus;

  return toGrowth(
    listed
      ? Object.fromEntries(Object.entries(listed).map(([stat, value]) => [stat.toLowerCase(), value]))
      : source ? { [source.StatType.toLowerCase()]: source.Bonus } : (BLAZE_BONUSES[key] ?? null),
  );
}

export interface PersonalBonus {
  name: string;
  description: string;
  fromLevel: number;
  boosts: Partial<Record<AbilityBonusStatKey, number>>;
  weaponBoosts?: StatBoostAbility['weaponBoosts'];
  attackOnly?: boolean;
}

const PERSONAL_BONUSES: Readonly<Record<string, readonly PersonalBonus[]>> = {
  Majide: [{ name: 'Hellbent Axe', description: 'When equipped with an axe, grants Atk+3.', fromLevel: 1, boosts: {}, weaponBoosts: { axe: { str: 3 } }, attackOnly: true }],
  Orchel: [{ name: 'Solid and Sturdy', description: 'Grants Def+5. Unit is armored. Cannot change to cavalry or flying.', fromLevel: 1, boosts: { def: 5 } }],
  Talimun: [{ name: 'Swashbuckler’s Luck', description: 'Grants Lck+3.', fromLevel: 1, boosts: { lck: 3 } }],
};

export function personalBonusesAt(unitName: string, level: number): PersonalBonus[] {
  const key = characterKey(unitName);
  const configured = (PERSONAL_BONUSES[key] ?? []).filter((bonus) => bonus.fromLevel <= level);
  const recruitment = (RECRUITMENT_FILES as { UnitId: string; PersonalAbility?: { Name: string; Description: string } | null }[])
    .find((file) => file.UnitId === key)?.PersonalAbility;
  if (!recruitment) return configured;

  const boosts: Partial<Record<AbilityBonusStatKey, number>> = {};
  for (const match of recruitment.Description.matchAll(/\b(Mov|Bld)\+(\d+)/gi)) {
    const stat = match[1].toLowerCase() as 'mov' | 'bld';
    boosts[stat] = (boosts[stat] ?? 0) + Number(match[2]);
  }

  return Object.keys(boosts).length > 0 && !configured.some((bonus) => bonus.name === recruitment.Name)
    ? [...configured, { name: recruitment.Name, description: recruitment.Description, fromLevel: 1, boosts }]
    : configured;
}

export interface InGameGear {
  equipment?: readonly string[];
  abilities: readonly StatBoostAbility[];
  weapon: WeaponKey | null;
  battalion: Battalion | null;
  excludeAttackOnlyPersonal?: boolean;
}

export const NO_GEAR: InGameGear = { abilities: [], weapon: null, battalion: null };

export function isMountedClass(className: string): boolean {
  return ((classMountTypes as Record<string, string>)[className] ?? 'None') !== 'None';
}

const ALL_ABILITIES = statBoostData as StatBoostAbility[];

export function abilityAt(ability: StatBoostAbility, level: number): StatBoostAbility | null {
  const family = abilityFamily(ability);
  const learned = ALL_ABILITIES.filter((candidate) => abilityFamily(candidate) === family && isLearned(candidate, level));

  if (learned.length === 0) {
    return isLearned(ability, level) ? ability : null;
  }

  return learned.reduce((latest, candidate) => ((candidate.learnedAt ?? 0) > (latest.learnedAt ?? 0) ? candidate : latest));
}

export function abilitiesAt(abilities: readonly StatBoostAbility[], level: number): StatBoostAbility[] {
  const byFamily = new Map<string, StatBoostAbility>();

  for (const ability of abilities) {
    const current = abilityAt(ability, level);

    if (current) {
      byFamily.set(abilityFamily(current), current);
    }
  }

  return [...byFamily.values()];
}

export function abilityLock(ability: StatBoostAbility, level: number): string | undefined {
  if (!isLearned(ability, level)) {
    return `Learned at Lv ${ability.learnedAt}`;
  }

  const current = abilityAt(ability, level);

  return current && current.name !== ability.name ? `Replaced by ${current.name} from Lv ${current.learnedAt}` : undefined;
}

export function statAbilityPickerGroups(abilities: readonly StatBoostAbility[], level: number) {
  const visible = abilities.flatMap((ability) => {
    if (!ability.characters) return [ability];
    if (ability.upgradeOf) return [];
    const current = abilityAt(ability, level);
    return current ? [current] : [];
  });
  return abilityPickerGroups(visible, (ability) => ability.characters ? undefined : abilityLock(ability, level))
    .map((group) => ({ ...group, items: group.items.map((item) => ({ ...item, id: item.family })) }));
}

export function usesWeapon(unitName: string, level: number, abilities: readonly StatBoostAbility[]): boolean {
  return [...abilitiesAt(abilities, level), ...personalBonusesAt(unitName, level)].some(
    (bonus) => bonus.weaponBoosts,
  );
}

export function inGameBonus(
  unitName: string,
  level: number,
  unitClass: UnitClass | null,
  mount: Mount | null,
  bondLevel: number | null,
  gear: InGameGear,
): GrowthRates {
  const parts = inGameBonusParts(unitName, level, unitClass, mount, bondLevel, gear);
  return sumGrowth(parts.classBonus, parts.assigned, parts.modifier);
}

export function inGameBonusParts(
  unitName: string,
  level: number,
  unitClass: UnitClass | null,
  mount: Mount | null,
  bondLevel: number | null,
  gear: InGameGear,
): { classBonus: GrowthRates; assigned: GrowthRates; modifier: GrowthRates } {
  const weapon = equipmentWeapon(gear.equipment);
  const assigned = assignedStatBonus(unitClass, mount, bondLevel, gear.battalion ?? null);
  const modifier = sumGrowth(
    ...equippedItems(gear.equipment).map(itemBoosts),
    abilityBoosts(abilitiesAt(gear.abilities, level), weapon),
    blazeBonusOf(unitName),
    abilityBoosts(personalBonusesAt(unitName, level).filter((bonus) => !gear.excludeAttackOnlyPersonal || !bonus.attackOnly), weapon),
  );
  for (const stat of STAT_KEYS) {
    const applied = capAssignedModifier(assigned[stat], modifier[stat]);
    assigned[stat] = applied.assigned;
    modifier[stat] = applied.modifier;
  }
  return { classBonus: toGrowth(unitClass?.bonusStats ?? null), assigned, modifier };
}
