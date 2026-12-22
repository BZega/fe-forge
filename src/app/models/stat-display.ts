import { buildFromStrength } from './recruitment.models';
import { StatKey } from './growth.models';

export const SHEET_GROWTH_DESCRIPTIONS: Record<StatKey, string> = {
  hp: 'Likelihood of increasing HP.',
  str: 'Likelihood of increasing Str.',
  mag: 'Likelihood of increasing Mag.',
  spd: 'Likelihood of increasing Spd.',
  dex: 'Likelihood of increasing Dex.',
  def: 'Likelihood of increasing Def.',
  res: 'Likelihood of increasing Res.',
  lck: 'Likelihood of increasing Lck.',
  cha: 'Likelihood of increasing Cha.',
};
export const SHEET_BASIC_DESCRIPTIONS: Record<StatKey, string> = {
  hp: "Unit's health. Unit is retired when the gauge drops to 0.",
  str: 'Strength. Affects damage the unit deals with physical attacks.',
  mag: 'Magic. Affects damage the unit deals with magical attacks.',
  spd: 'Speed. Contributes to Avo. Also affects attack speed.',
  dex: 'Dexterity. Determines hit rate and frequency of critical hits.',
  def: 'Defense. Reduces damage from physical attacks.',
  res: 'Resistance. Reduces damage from magical attacks.',
  lck: 'Luck. Has various effects, including lowering risk of enemy criticals.',
  cha: "Charm. Raises gambits' hit rate.",
};
export const SHEET_IDENTITY_DESCRIPTIONS = {
  mov: 'Movement. Determines how many spaces a unit can move.',
  bld: 'Build. Reduces attack speed cost of heavy weapons and equipment.',
};
export const SHEET_ATTACK_DESCRIPTIONS = {
  Atk: "The offensive power of the unit's physical or magical attacks.",
  Phys: "Physical attack. The unit's attack power using a physical weapon.",
  Mys: "Magical attack. The unit's attack power using magic or a magical weapon.",
};
export const SHEET_COMBAT_DESCRIPTIONS = {
  prt: 'Protection. Reduces damage from physical attacks. Benefits from Shld.',
  attackSpeed: "Attack Speed. If at least 4 higher than foe's, unit can make a follow-up attack.",
  rsl: 'Resilience. Reduces damage from magical attacks. Benefits from Shld.',
  hit: 'Hit rate. Determines the odds of landing an attack.',
  avo: 'Avoid. Determines the odds of evading an attack.',
  crit: 'Critical rate. Determines the odds of landing a critical hit (triple damage).',
  ddg: 'Dodge. Determines the odds of avoiding a critical hit.',
  range: 'Range. Distance from which the unit can attack an enemy.',
  rating: "The sum of the unit's key stats.",
};

export function statBreakdown(base: number | string, classBonus = 0, assigned = 0, modifier = 0, minimum = false): string {
  const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;
  return `Base Value ${base}; Class ${signed(classBonus)}; Assigned ${signed(assigned)}; Modifier ${signed(modifier)}${minimum ? '; Minimum 0' : ''}`;
}

export function growthBreakdown(base: number | string, classBonus = 0, assigned = 0, modifier = 0): string {
  const suffix = '%';
  const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}${suffix}`;
  return `Base Value ${base}${suffix}; Class ${signed(classBonus)}; Assigned ${signed(assigned)}; Modifier ${signed(modifier)}`;
}

export interface CompactBreakdown {
  base: string;
  bonuses: { label: 'Class' | 'Assigned' | 'Modifier'; value: string; highlighted: boolean }[];
  minimum?: boolean;
}

export function compactBreakdown(base: number | string, classBonus = 0, assigned = 0, modifier = 0, suffix = '', minimum = false): CompactBreakdown {
  const bonuses: CompactBreakdown['bonuses'] = [];
  for (const [label, value] of [['Class', classBonus], ['Assigned', assigned], ['Modifier', modifier]] as const) {
    if (value !== 0) {
      bonuses.push({ label, value: `${value > 0 ? '+' : ''}${value}${suffix}`, highlighted: label !== 'Class' && value > 0 });
    }
  }
  const shownBase = typeof base === 'string' && /^(?:—|--|unknown)$/.test(base) ? 0 : base;
  return { base: `${shownBase}${suffix}`, bonuses, ...(minimum ? { minimum: true } : {}) };
}

export function buildBreakdown(baseStrength: number, classBonus: number, assigned: number, modifier: number, buildBonus: number): CompactBreakdown {
  const base = buildFromStrength(baseStrength + classBonus);
  const withAssigned = buildFromStrength(baseStrength + classBonus + assigned);
  const total = buildFromStrength(baseStrength + classBonus + assigned + modifier);
  return compactBreakdown(base, 0, withAssigned - base, total - withAssigned + buildBonus);
}

export function hasStatBonus(modifier: number): boolean {
  return modifier > 0;
}
