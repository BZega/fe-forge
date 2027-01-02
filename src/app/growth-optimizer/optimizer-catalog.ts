import { classUnlockLevel, examUnlockLevel, isGuaranteedExamClass } from '../models/class-levels';
import { canReceiveClassFloor } from '../models/character-restrictions';
import { OptimizerClass, OptimizerProfile, toStatArray } from '../models/growth-optimizer';
import { bondLevelOf, characterKey, CLASS_LEVEL_CONFIGS, growthTotal, Mount, MountType, STAT_KEYS, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { mountAccess } from '../models/optimizer-route';
import { levelUpGrowth, SIGNATURE_MOUNTS } from '../models/recruitment.models';

export interface ProfileRef {
  classId: number;
  mountId: number | null;
  bondLevel: number | null;
}

export interface CatalogSource {
  /** With any growth variant already applied. */
  unit: Unit;
  unitName: string;
  /** Every class the character can use. */
  classes: readonly UnitClass[];
  /** Whether the search may choose a class the player has not already planned. */
  suggestClass: (unitClass: UnitClass) => boolean;
  mounts: readonly Mount[];
  mountTypeOf: (className: string) => MountType;
  /** Bond level of each named mount the player has, by mount id. */
  enabledMounts: ReadonlyMap<number, number>;
  part3Level: number | null;
  /** Class and mount pairs already on the timeline, which may not be ones the search would choose. */
  planned: readonly ProfileRef[];
  /** Classes the timeline takes exams for, whether or not it uses them. */
  plannedClassIds: readonly number[];
}

export interface OptimizerCatalog {
  classes: OptimizerClass[];
  profiles: OptimizerProfile[];
  classIndex(classId: number): number;
  profileIndex(ref: ProfileRef): number;
}

/** The mount every class of this type has: zero growth, no bond levels, named after its type. */
export function baseMountOf(mounts: readonly Mount[], type: MountType): Mount {
  const found = mounts.filter((mount) => mount.type === type && mount.name === type);
  if (found.length !== 1 || found[0].bondLevels.length || STAT_KEYS.some((stat) => found[0][stat] !== 0)) {
    throw new Error(`The base ${type} mount data is missing or invalid.`);
  }
  return found[0];
}

export function buildCatalog(source: CatalogSource): OptimizerCatalog {
  const { unit, unitName, mounts } = source;
  const plannedClasses = new Set([...source.planned.map((ref) => ref.classId), ...source.plannedClassIds]);
  const usable = source.classes.filter((unitClass) => source.suggestClass(unitClass) || plannedClasses.has(unitClass.id));
  const classes = usable.map((unitClass): OptimizerClass => ({
    id: unitClass.id,
    name: unitClass.name,
    reclassLevel: classUnlockLevel(unitClass),
    examLevel: examUnlockLevel(unitClass, unitName, source.part3Level),
    guaranteedExam: isGuaranteedExamClass(unitClass),
    floors: canReceiveClassFloor(unitName, unitClass.name) ? toStatArray(toGrowth(unitClass.classFloorStats)) : null,
    suggested: source.suggestClass(unitClass),
  }));
  const profiles: OptimizerProfile[] = [];
  const indexes = new Map<string, number>();
  const ownMount = SIGNATURE_MOUNTS[characterKey(unitName)]?.mount ?? null;

  const add = (unitClass: UnitClass, classIndex: number, mount: Mount | null, bondLevel: number | null, canSuggest: boolean) => {
    const key = refKey({ classId: unitClass.id, mountId: mount?.id ?? null, bondLevel });
    const existing = indexes.get(key);
    if (existing !== undefined) return;
    const enabled = mount ? source.enabledMounts.get(mount.id) : undefined;
    const access = mountAccess(mount, ownMount);
    const levels = [1, ...(CLASS_LEVEL_CONFIGS[unitClass.name]?.levels ?? [])];
    indexes.set(key, profiles.length);
    profiles.push({
      classIndex,
      mountId: mount?.id ?? null,
      bondLevel,
      access,
      owned: access === 'none' || access === 'base' || (enabled !== undefined && (bondLevel ?? 0) <= enabled),
      suggested: canSuggest,
      rates: [...new Set(levels)].sort((first, second) => first - second).map((fromLevel) => ({
        fromLevel, values: toStatArray(levelUpGrowth(unit, unitClass, fromLevel, mount, bondLevel)),
      })),
    });
  };

  usable.forEach((unitClass, classIndex) => {
    const type = source.mountTypeOf(unitClass.name);
    const canSuggest = source.suggestClass(unitClass);
    if (type === 'None') {
      add(unitClass, classIndex, null, null, canSuggest);
      return;
    }
    add(unitClass, classIndex, baseMountOf(mounts, type), null, canSuggest);
    for (const mount of [...mounts].sort((first, second) => growthTotal(second) - growthTotal(first) || first.id - second.id)) {
      const bondLevel = source.enabledMounts.get(mount.id);
      if (mount.type === type && mount.name !== type && bondLevel !== undefined) {
        add(unitClass, classIndex, mount, bondLevelOf(mount, bondLevel)?.level ?? null, canSuggest);
      }
    }
  });
  for (const ref of source.planned) {
    const classIndex = usable.findIndex((unitClass) => unitClass.id === ref.classId);
    const mount = ref.mountId === null ? null : mounts.find((candidate) => candidate.id === ref.mountId) ?? null;
    if (classIndex >= 0) add(usable[classIndex], classIndex, mount, ref.bondLevel, false);
  }

  return {
    classes,
    profiles,
    classIndex: (classId) => classes.findIndex((unitClass) => unitClass.id === classId),
    profileIndex: (ref) => indexes.get(refKey(ref)) ?? -1,
  };
}

function refKey(ref: ProfileRef): string {
  return `${ref.classId}:${ref.mountId ?? '-'}:${ref.bondLevel ?? '-'}`;
}
