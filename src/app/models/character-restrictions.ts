import { characterKey, FEMALE_ONLY_CLASS_NAMES, MountType, SkillKey, Unit, UnitClass } from './growth.models';

const FIXED_CLASSES: Readonly<Record<string, string>> = {
  Klapka: 'Guardian',
  Tahonia: 'Battlemaster',
  Aurora: 'The Trident',
  Jurah: 'The Avatar',
  Smyrnos: 'The Avatar'
};

const BLOCKED_SKILLS: Readonly<Partial<Record<string, readonly SkillKey[]>>> = {
  Goliath: ['riding', 'flying'],
  Orchel: ['riding', 'flying'],
};

export function fixedClassNameFor(unitName: string): string | null {
  const name = unitName === 'Tohonia' ? 'Tahonia' : characterKey(unitName);
  return FIXED_CLASSES[name] ?? null;
}

export function blockedSkillsFor(unitName: string): readonly SkillKey[] {
  return BLOCKED_SKILLS[characterKey(unitName)] ?? [];
}

export function canUseClass(unit: Unit | null | undefined, unitClass: UnitClass, mountTypeOfClass: (name: string) => MountType): boolean {
  if (!unit) return true;
  const fixedClass = fixedClassNameFor(unit.name);
  if (fixedClass) return unitClass.name === fixedClass;
  if (unit.gender !== 'Female' && FEMALE_ONLY_CLASS_NAMES.has(unitClass.name)) return false;
  return unit.canUseMounts || mountTypeOfClass(unitClass.name) === 'None';
}
