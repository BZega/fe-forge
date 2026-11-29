import { characterKey, SkillKey } from './growth.models';

const FIXED_CLASSES: Readonly<Record<string, string>> = {
  Klapka: 'Guardian',
  Tahonia: 'Battlemaster',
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
