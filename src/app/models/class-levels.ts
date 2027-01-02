import { characterKey, ClassRank, UnitClass } from './growth.models';

export const RANK_UNLOCK_LEVELS: Readonly<Record<ClassRank, number>> = {
  Base: 1, Beginner: 1, Speciality: 15, Advanced: 30, Master: 40, Divine: 1,
};

const ANY_LEVEL_CLASS_NAMES: ReadonlySet<string> = new Set(['Dancer']);

export function classUnlockLevel(unitClass: UnitClass): number {
  return ANY_LEVEL_CLASS_NAMES.has(unitClass.name) ? 1 : RANK_UNLOCK_LEVELS[unitClass.rank];
}

export function isGuaranteedExamClass(unitClass: { name: string; rank: string }): boolean {
  return unitClass.name === 'Dancer' || unitClass.rank === 'Divine';
}

/** The first level an exam for the class can be taken before, or null when it needs Part 3 and no Part 3 level is set. */
export function examUnlockLevel(unitClass: UnitClass, unitName: string, part3Level: number | null): number | null {
  const needsPart3 = unitClass.rank === 'Master' || unitClass.rank === 'Divine'
    || (unitClass.name === 'Dancer' && characterKey(unitName) !== 'Leda');
  return needsPart3 ? part3Level : classUnlockLevel(unitClass);
}
