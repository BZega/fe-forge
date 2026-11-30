import { firstValueFrom } from 'rxjs';
import { GrowthDataService } from '../services/growth-data.service';
import { baselineDistributions, baselineSteps, CHARACTER_BASELINES } from './character-baseline';
import { baseStatsOf, MAX_BASE_STATS, Mount, STAT_KEYS, Unit, UnitClass } from './growth.models';
import { summarize } from './stat-distribution';

describe('typical character baselines', () => {
  const api = new GrowthDataService();
  let unit: Unit;
  let classes: UnitClass[];
  let mounts: Mount[];
  beforeEach(async () => {
    unit = (await firstValueFrom(api.getUnits()))[0];
    classes = await firstValueFrom(api.getClasses());
    mounts = await firstValueFrom(api.getMounts());
  });

  it('has an independent editable plan for every unit and variant', async () => {
    const units = await firstValueFrom(api.getUnits());
    expect(Object.keys(CHARACTER_BASELINES).length).toBe(units.length);
    for (const character of units) {
      expect(CHARACTER_BASELINES[character.name]).toBeDefined();
      const steps = baselineSteps(character, classes, { mounts, mountTypeOfClass: (name) => api.mountTypeOfClass(name) });
      expect(steps[0].fromLevel).toBe(1);
      expect(steps.length).toBe(CHARACTER_BASELINES[character.name].length
        + (CHARACTER_BASELINES[character.name].some(([level]) => level === 1) ? 0 : 1));
    }
  });

  it('applies the transition floor at the specified level and the new growth on subsequent levels', () => {
    const modified = classes.map((candidate) => candidate.name === 'Gladiator'
      ? { ...candidate, str: 100, classFloorStats: { ...candidate.classFloorStats, str: 40 } } : candidate);
    const character = { ...unit, str: 0 };
    const options = { plans: { [unit.name]: [[5, 'Gladiator']] as const } };
    expect(baselineDistributions(character, 4, modified, options).str.min).toBe(baseStatsOf(unit.name)!.str);
    expect(baselineDistributions(character, 5, modified, options).str.min).toBe(40);
    expect(baselineDistributions(character, 6, modified, options).str.min).toBe(41);
  });

  it('uses edited schedules deterministically and rejects duplicate levels or unknown classes', () => {
    const plans = { [unit.name]: [[35, 'Shido'], [5, 'Gladiator']] as const };
    expect(baselineSteps(unit, classes, { plans }).map((step) => step.fromLevel)).toEqual([1, 5, 35]);
    expect(baselineDistributions(unit, 50, classes, { plans })).toEqual(baselineDistributions(unit, 50, classes, { plans }));
    expect(() => baselineSteps(unit, classes, { plans: { [unit.name]: [[5, 'Not a class']] } })).toThrowError(/Unknown/);
    expect(() => baselineSteps(unit, classes, { plans: { [unit.name]: [[5, 'Gladiator'], [5, 'Myrmidon']] } })).toThrowError(/duplicate/);
  });

  it('caps level-99 distributions without mutating the character base stats', () => {
    const original = { ...baseStatsOf(unit.name)! };
    const projected = baselineDistributions(api.withGrowthBonus(unit), 99, classes, { mounts, mountTypeOfClass: (name) => api.mountTypeOfClass(name) });
    for (const stat of STAT_KEYS) expect(projected[stat].min + projected[stat].probs.length - 1).toBeLessThanOrEqual(MAX_BASE_STATS[stat]);
    expect(baseStatsOf(unit.name)).toEqual(original);
  });

  it('includes optional mount bond growth and rejects incompatible baseline mounts', async () => {
    const mounts = await firstValueFrom(api.getMounts());
    const mount = mounts.find((candidate) => candidate.name === 'Wild Ornius')!;
    const options = { mounts, mountTypeOfClass: (name: string) => api.mountTypeOfClass(name) };
    const mountedPlans = { [unit.name]: [[5, 'Ornius Rider', mount.name, 5]] as const };
    const unmountedPlans = { [unit.name]: [[5, 'Ornius Rider']] as const };
    const character = { ...unit, dex: 0 };
    const mounted = baselineDistributions(character, 6, classes, { ...options, plans: mountedPlans });
    const unmounted = baselineDistributions(character, 6, classes, { ...options, plans: unmountedPlans });
    expect(summarize(mounted.dex).mean - summarize(unmounted.dex).mean).toBeCloseTo(0.15, 12);
    expect(() => baselineSteps(unit, classes, { ...options, plans: { [unit.name]: [[5, 'Gladiator', mount.name, 5]] } }))
      .toThrowError(/does not match/);
  });
});