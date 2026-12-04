import { ProgressionLevel } from './class-progression';
import { GrowthRates, MAX_BASE_STATS, STAT_KEYS, toGrowth } from './growth.models';

export interface PlannedLevel {
  growth: number[];
  gains: number[];
  floors: number[] | null;
  classId: number | null;
  mountId: number | null;
  bondLevel: number | null;
  change: boolean;
}

export interface ProgressionPlan {
  version: 1;
  startLevel?: number;
  levels: PlannedLevel[];
}

export function planProgression(levels: readonly ProgressionLevel[], startLevel = 1): ProgressionPlan {
  return { version: 1, startLevel, levels: levels.map((row) => ({
    growth: STAT_KEYS.map((stat) => row.growth[stat]),
    gains: STAT_KEYS.map((stat) => row.gains[stat]),
    floors: row.floors ? STAT_KEYS.map((stat) => row.floors![stat]) : null,
    classId: row.state.classId,
    mountId: row.state.mountId,
    bondLevel: row.state.bondLevel ?? null,
    change: row.change !== null,
  })) };
}

export function planGrowth(values: readonly number[]): GrowthRates {
  const result = toGrowth(null);
  STAT_KEYS.forEach((stat, index) => result[stat] = values[index]);
  return result;
}

export function applyPlannedLevel(stats: GrowthRates, step: PlannedLevel): GrowthRates {
  const result = toGrowth(null);
  STAT_KEYS.forEach((stat, index) => {
    result[stat] = Math.min(MAX_BASE_STATS[stat], Math.max(stats[stat] + step.gains[index], step.floors?.[index] ?? 0));
  });
  return result;
}

export function plannedStats(stats: GrowthRates, level: number, plan: ProgressionPlan): GrowthRates {
  return plan.levels.slice(Math.max(0, level - (plan.startLevel ?? 1))).reduce(applyPlannedLevel, { ...stats });
}

export function validPlan(value: unknown): value is ProgressionPlan {
  if (!value || typeof value !== 'object') return false;
  const plan = value as ProgressionPlan;
  const startLevel = plan.startLevel ?? 1;
  if (plan.version !== 1 || !Number.isInteger(startLevel) || startLevel < 1 || startLevel > 99
    || !Array.isArray(plan.levels) || plan.levels.length !== 99 - startLevel) return false;
  const vector = (items: unknown, nonnegative = true) => Array.isArray(items) && items.length === STAT_KEYS.length
    && items.every((entry) => typeof entry === 'number' && Number.isFinite(entry) && (!nonnegative || entry >= 0));
  const identifier = (id: unknown) => id === null || (Number.isInteger(id) && (id as number) >= 0);
  return plan.levels.every((step) => !!step && vector(step.growth, false) && vector(step.gains)
    && (step.floors === null || vector(step.floors)) && identifier(step.classId) && identifier(step.mountId)
    && (step.bondLevel === null || (Number.isInteger(step.bondLevel) && step.bondLevel >= 1 && step.bondLevel <= 5))
    && typeof step.change === 'boolean');
}