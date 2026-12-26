import baselineData from '../data/character-baselines.json';
import { baseStatsOf, capBaseStats, characterKey, GrowthRates, Mount, MountType, STAT_KEYS, StatKey, toGrowth, Unit, UnitClass } from './growth.models';
import { levelUpGrowth, stepAtLevel } from './recruitment.models';
import { projectDistributions, StatDistribution } from './stat-distribution';

export type BaselineCombo = readonly [level: number, className: string, mountName?: string | null, bondLevel?: number];
export type CharacterBaselines = Readonly<Record<string, readonly BaselineCombo[]>>;
export const CHARACTER_BASELINES = baselineData as unknown as CharacterBaselines;
export interface BaselineStep { fromLevel: number; unitClass: UnitClass; mount: Mount | null; bondLevel: number | null }
export interface BaselineOptions {
  plans?: CharacterBaselines;
  mounts?: readonly Mount[];
  mountTypeOfClass?: (name: string) => MountType;
}

export function baselineSteps(unit: Unit, classes: readonly UnitClass[], options: BaselineOptions = {}): BaselineStep[] {
  const plans = options.plans ?? CHARACTER_BASELINES;
  const combos = plans[unit.name] ?? plans[characterKey(unit.name)];
  if (!combos) throw new Error(`No typical build is configured for ${unit.name}.`);
  const baseClass = classes.find((candidate) => candidate.rank === 'Base');
  if (!baseClass) throw new Error('The typical build requires a Base class.');
  const seenLevels = new Set<number>();
  const steps = combos.map(([level, className, mountName, requestedBond]): BaselineStep => {
    if (!Number.isInteger(level) || level < 1 || level > 99 || seenLevels.has(level)) {
      throw new Error(`Invalid or duplicate typical-build level ${level} for ${unit.name}.`);
    }
    seenLevels.add(level);
    const unitClass = classes.find((candidate) => candidate.name === className);
    if (!unitClass) throw new Error(`Unknown typical-build class "${className}" for ${unit.name}.`);
    const mount = mountName ? options.mounts?.find((candidate) => candidate.name === mountName) ?? null : null;
    if (mountName && !mount) throw new Error(`Unknown typical-build mount "${mountName}" for ${unit.name}.`);
    if (mount && options.mountTypeOfClass && mount.type !== options.mountTypeOfClass(className)) {
      throw new Error(`The typical-build mount does not match ${className}.`);
    }
    const bondLevel = mount ? requestedBond ?? 5 : null;
    if (bondLevel !== null && (!Number.isInteger(bondLevel) || bondLevel < 1 || bondLevel > 5)) {
      throw new Error(`Invalid typical-build mount bond for ${unit.name}.`);
    }
    return { fromLevel: level, unitClass, mount, bondLevel };
  }).sort((first, second) => first.fromLevel - second.fromLevel);
  if (steps[0]?.fromLevel !== 1) steps.unshift({ fromLevel: 1, unitClass: baseClass, mount: null, bondLevel: null });
  return steps;
}

export function baselineDistributions(unit: Unit, level: number, classes: readonly UnitClass[], options: BaselineOptions = {}): Record<StatKey, StatDistribution> {
  if (!Number.isInteger(level) || level < 1 || level > 99) throw new Error('Typical-build level must be between 1 and 99.');
  const steps = baselineSteps(unit, classes, options);
  const base = baseStatsOf(unit.name) ?? toGrowth(unit);
  const start = capBaseStats(Object.fromEntries(STAT_KEYS.map((stat) =>
    [stat, Math.max(base[stat], steps[0].unitClass.classFloorStats[stat])])) as GrowthRates);
  const seenClasses = new Set([steps[0].unitClass.id]);
  const floors = new Map<number, GrowthRates>();
  for (const step of steps.slice(1)) {
    if (!seenClasses.has(step.unitClass.id)) floors.set(step.fromLevel, toGrowth(step.unitClass.classFloorStats));
    seenClasses.add(step.unitClass.id);
  }
  return projectDistributions(start, 1, level, {
    growthAt: (at) => {
      const step = stepAtLevel(steps, at)!;
      return levelUpGrowth(unit, step.unitClass, at + 1, step.mount, step.bondLevel);
    },
    floorsAt: (at) => floors.get(at) ?? null,
  });
}