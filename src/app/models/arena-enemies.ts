import enemyData from '../data/enemy.json';
import { classIcons, portraitUrl } from '../icon-links';
import { classUnlockLevel } from './class-levels';
import { applyClassTransition, createProgression, DEFAULT_PROGRESSION_CONFIG, levelProgression, ProgressionContext, seededRandom } from './class-progression';
import { classLabel, GrowthRates, hasBondLevels, Mount, MountType, Unit, UnitClass } from './growth.models';

export interface EnemyPathStep {
  level: number;
  className: string;
  mountName?: string;
}

export interface EnemyArchetype {
  character: string;
  role: string;
  path: readonly EnemyPathStep[];
}

export interface ArenaEnemy {
  id: number;
  character: string;
  role: string;
  level: number;
  className: string;
  mountName: string | null;
  stats: GrowthRates;
  portrait: string | null;
  classImage: string | null;
}

export const ENEMY_ARCHETYPES: readonly EnemyArchetype[] = enemyData;

export function generateArenaEnemies(level: number, seed: number, count: number, units: readonly Unit[],
  classes: readonly UnitClass[], mounts: readonly Mount[], mountTypeOfClass: (name: string) => MountType,
  growthUnit: (unit: Unit) => Unit, archetypes: readonly EnemyArchetype[] = ENEMY_ARCHETYPES): ArenaEnemy[] {
  if (!Number.isInteger(level) || level < 1 || level > DEFAULT_PROGRESSION_CONFIG.maxLevel || !archetypes.length) {
    throw new Error('Invalid enemy level or empty enemy archetypes.');
  }
  const context: ProgressionContext = { classes, mounts, canUseClass: () => true,
    unlockLevel: classUnlockLevel, mountTypeOfClass, growthUnit };
  const random = seededRandom(seed);
  return Array.from({ length: count }, (_, index) => {
    const archetype = archetypes[Math.floor(random.next() * archetypes.length)];
    const unit = units.find((entry) => entry.name === archetype.character);
    const path = [...archetype.path].sort((first, second) => first.level - second.level);
    if (!unit || !path.length || path[0].level !== 1 || path.some((step, position) =>
      !Number.isInteger(step.level) || step.level < 1 || step.level > 99 || (position > 0 && step.level === path[position - 1].level))) {
      throw new Error(`Invalid enemy path for ${archetype.character}.`);
    }
    const resolve = (step: EnemyPathStep) => {
      const unitClass = classes.find((entry) => entry.name === step.className);
      if (!unitClass) throw new Error(`Unknown class ${step.className} in ${archetype.character}'s enemy path.`);
      const type = mountTypeOfClass(unitClass.name);
      const mount = type === 'None' ? null : mounts.find((entry) => entry.type === type
        && hasBondLevels(entry) && (!step.mountName || entry.name === step.mountName)) ?? null;
      if (step.mountName && (!mount || type === 'None')) throw new Error(`Invalid mount ${step.mountName} in ${archetype.character}'s enemy path.`);
      return { unitClass, mount };
    };
    const start = resolve(path[0]);
    let state = createProgression(unit, Math.floor(random.next() * 4294967296), context, DEFAULT_PROGRESSION_CONFIG,
      { unitClass: start.unitClass, mount: start.mount, allowClassChanges: false });
    while (state.level < level) {
      state = levelProgression(unit, state, context)!.state;
      const step = path.find((entry) => entry.level === state.level);
      if (step) {
        const { unitClass, mount } = resolve(step);
        const firstVisit = !state.visitedClassIds.includes(unitClass.id);
        const transition = applyClassTransition(state.stats, state.distributions, unitClass, mount, firstVisit);
        state = { ...state, stats: transition.stats, distributions: transition.distributions, modifiers: transition.modifiers,
          classId: unitClass.id, mountId: mount?.id ?? null, bondLevel: mount ? DEFAULT_PROGRESSION_CONFIG.bondLevel : null,
          visitedClassIds: firstVisit ? [...state.visitedClassIds, unitClass.id] : state.visitedClassIds };
      }
    }
    const finalClass = classes.find((entry) => entry.id === state.classId)!;
    const icons = classIcons(classLabel(finalClass.name, unit));
    return { id: index, character: unit.name, role: archetype.role, level: state.level, className: finalClass.name,
      mountName: mounts.find((entry) => entry.id === state.mountId)?.name ?? null, stats: state.stats,
      portrait: portraitUrl(unit.name), classImage: (icons.find((icon) => icon.label === unit.gender) ?? icons[0])?.src ?? null };
  });
}