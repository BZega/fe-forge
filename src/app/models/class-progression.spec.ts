import { firstValueFrom } from 'rxjs';
import { GrowthDataService } from '../services/growth-data.service';
import { advanceProgression, createProgression, DEFAULT_PROGRESSION_CONFIG, classWeight, classChangeProbability, eligibleClasses, expectedTier, growthAlignment, masteryAffinity, movementAffinity, levelProgression, promotionProbability, promotionWindow, progressionChangeProbability, ProgressionContext, rollArchetype, seededRandom, tierIndex, tierSelectionWeight, weightedRandom } from './class-progression';
import { SkillKey, Unit, UnitClass, toGrowth } from './growth.models';
import { DistributionSummary } from './stat-distribution';
import { levelUpGrowth } from './recruitment.models';

describe('weighted class progression', () => {
  const api = new GrowthDataService();
  let unit: Unit;
  let sword: UnitClass;
  let magic: UnitClass;
  beforeEach(async () => {
    unit = (await firstValueFrom(api.getUnits()))[0];
    const classes = await firstValueFrom(api.getClasses());
    const template = classes[0];
    const makeClass = (id: number, skill: SkillKey): UnitClass => ({ ...template, id, rank: 'Beginner',
      skills: { ...template.skills, sword: false, spear: false, axe: false, bow: false, gauntlet: false, blackMagic: false, whiteMagic: false, [skill]: true },
      skillExpBonus: { ...template.skillExpBonus, [skill]: 3 } });
    sword = makeClass(100, 'sword');
    magic = makeClass(101, 'blackMagic');
    unit = { ...unit, skillPreference: { ...unit.skillPreference, sword: 'good', blackMagic: 'bad' } };
  });

  it('uses the configured tenure thresholds without ever saturating to a forced default change', () => {
    for (const [tenure, chance] of [[0, 0], [2, 0], [3, 0.05], [5, 0.05], [6, 0.1], [9, 0.1],
      [10, 0.2], [14, 0.2], [15, 0.3], [19, 0.3], [20, 0.4], [98, 0.4]]) {
      expect(classChangeProbability(99, tenure)).toBe(chance);
    }
    expect(classChangeProbability(4, 20)).toBe(0);
  });

  it('adds the tier-unlock bonus and decays it over subsequent levels', () => {
    for (const [level, chance] of [[20, 0.35], [21, 0.3], [22, 0.25], [23, 0.2], [24, 0.15], [25, 0.1]]) {
      expect(classChangeProbability(level, 6)).toBeCloseTo(chance, 12);
    }
    expect(classChangeProbability(45, 0)).toBe(0.25);
    expect(classChangeProbability(45, 20)).toBeCloseTo(0.65, 12);
    expect(classChangeProbability(20, 6, DEFAULT_PROGRESSION_CONFIG, [5])).toBe(0.1);
  });

  it('starts each promotion window at 1%, reaches 85% at its gate, and guarantees advancement two levels later', () => {
    for (let tier = 1; tier < DEFAULT_PROGRESSION_CONFIG.tiers.length; tier++) {
      const window = promotionWindow(tier);
      const gate = DEFAULT_PROGRESSION_CONFIG.tiers[tier].gate;
      expect(promotionProbability(window.startLevel - 1, tier)).toBe(0);
      expect(promotionProbability(window.startLevel, tier)).toBe(0.01);
      expect(promotionProbability(gate, tier)).toBe(0.85);
      expect(promotionProbability(gate + 1, tier)).toBeGreaterThan(0.85);
      expect(promotionProbability(window.guaranteedLevel, tier)).toBe(1);
      expect(promotionProbability(window.guaranteedLevel + 20, tier)).toBe(1);
      const lastGain = promotionProbability(gate - 1, tier) - promotionProbability(gate - 2, tier);
      const earlierGain = promotionProbability(gate - 2, tier) - promotionProbability(gate - 3, tier);
      expect(lastGain).toBeGreaterThan(earlierGain);
    }
    expect(promotionProbability(75, 6)).toBe(0);
  });

  it('supports per-tier timing and target overrides and resets late-starting curves without moving deadlines', () => {
    const config = { ...DEFAULT_PROGRESSION_CONFIG, tiers: DEFAULT_PROGRESSION_CONFIG.tiers.map((tier) =>
      tier.ranks.includes('Speciality') ? { ...tier, promotion: { startLevel: 12, initialChance: 0.02, gateChance: 0.9, guaranteedLevel: 21, exponent: 3 } } : tier) };
    expect(promotionProbability(11, 2, config)).toBe(0);
    expect(promotionProbability(12, 2, config)).toBe(0.02);
    expect(promotionProbability(20, 2, config)).toBe(0.9);
    expect(promotionProbability(21, 2, config)).toBe(1);
    expect(promotionProbability(12, 2, DEFAULT_PROGRESSION_CONFIG, 12)).toBe(0.01);
    expect(promotionProbability(13, 2, DEFAULT_PROGRESSION_CONFIG, 12)).toBeGreaterThan(0.01);
    expect(promotionProbability(20, 2, DEFAULT_PROGRESSION_CONFIG, 12)).toBe(0.85);
    expect(promotionProbability(22, 2, DEFAULT_PROGRESSION_CONFIG, 21)).toBe(1);
  });

  it('uses soft tier targets but preserves hard character restrictions', () => {
    expect(eligibleClasses(unit, [sword], 4, 1, () => true, () => 1)).toEqual([sword]);
    expect(eligibleClasses(unit, [sword], 5, 1, () => false, () => 1)).toEqual([]);
    expect(eligibleClasses(unit, [sword], 5, 1, () => true, () => 10)).toEqual([sword]);
    expect(eligibleClasses(unit, [sword], 10, 1, () => true, () => 10)).toEqual([sword]);
  });

  it('favors boons but never eliminates banes', () => {
    const neutralConfig = { ...DEFAULT_PROGRESSION_CONFIG, archetypes: {
      ...DEFAULT_PROGRESSION_CONFIG.archetypes, wildcard: { probability: 1, affinity: 1, continuity: 1, statFit: 0 },
    } };
    expect(classWeight(unit, sword, null, 'wildcard', toGrowth(unit), null, neutralConfig)).toBeCloseTo(1.15 ** 3, 12);
    expect(classWeight(unit, magic, null, 'wildcard', toGrowth(unit), null, neutralConfig)).toBeCloseTo(0.8 ** 3, 12);
    const paired = { ...sword, skillExpBonus: { ...sword.skillExpBonus, axe: 2 } };
    const boonPair = { ...unit, skillPreference: { ...unit.skillPreference, axe: 'good' as const } };
    const banePair = { ...unit, skillPreference: { ...unit.skillPreference, sword: 'bad' as const, axe: 'bad' as const } };
    expect(masteryAffinity(boonPair, paired)).toBeCloseTo(1.15 ** 5, 12);
    expect(masteryAffinity(banePair, paired)).toBeCloseTo(0.8 ** 5, 12);
  });

  it('reduces older-tier selection as later gates unlock and the character ages', () => {
    const specialty = { ...sword, rank: 'Speciality' as const };
    const advanced = { ...sword, rank: 'Advanced' as const };
    const master = { ...sword, rank: 'Master' as const };
    const divine = { ...sword, rank: 'Divine' as const };
    expect(tierSelectionWeight(specialty, 20, 2)).toBe(1);
    expect(tierSelectionWeight(specialty, 45, 4)).toBeLessThan(tierSelectionWeight(advanced, 45, 4));
    expect(tierSelectionWeight(specialty, 75, 4)).toBeLessThan(tierSelectionWeight(specialty, 45, 4));
    expect(tierSelectionWeight(specialty, 99, 4)).toBeGreaterThan(0);
    expect(tierSelectionWeight(master, 75, 5)).toBeLessThan(1);
    expect(tierSelectionWeight(divine, 75, 5)).toBe(1);
    expect(tierSelectionWeight(advanced, 75, 3)).toBe(1);
  });

  it('makes Myrmidon approximately 1% of a neutral level-75 pool and favors Master/Divine', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const available = DEFAULT_PROGRESSION_CONFIG.tiers.flatMap((_, tier) =>
      eligibleClasses(unit, classes, 75, tier, () => true, () => 1));
    const weights = available.map((candidate) => ({ candidate, weight: tierSelectionWeight(candidate, 75, 5) }));
    const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
    const myrmidon = weights.find((entry) => entry.candidate.name === 'Myrmidon')!;
    expect(myrmidon.weight / total).toBeGreaterThan(0.005);
    expect(myrmidon.weight / total).toBeLessThan(0.015);
    const highest = weights.filter((entry) => tierIndex(entry.candidate) >= 4).reduce((sum, entry) => sum + entry.weight, 0);
    expect(highest / total).toBeGreaterThan(0.6);
  });

  it('makes traditionalists affinity-driven and wildcards nearly uniform', () => {
    const ratio = (archetype: 'traditionalist' | 'wildcard') => classWeight(unit, sword, null, archetype, toGrowth(unit))
      / classWeight(unit, magic, null, archetype, toGrowth(unit));
    expect(ratio('traditionalist')).toBeGreaterThan(5);
    expect(ratio('wildcard')).toBeLessThan(1.2);
  });

  it('makes specialists favor continuity more than adventurers', () => {
    const neutral = { ...unit, skillPreference: { ...unit.skillPreference, sword: 'neutral' as const, blackMagic: 'neutral' as const } };
    expect(classWeight(neutral, sword, sword, 'specialist', toGrowth(unit)))
      .toBeGreaterThan(classWeight(neutral, sword, sword, 'adventurer', toGrowth(unit)));
  });

  it('scales all mastery bonuses and leaves neutral skills unbiased', () => {
    const character = { ...unit, skillPreference: { ...unit.skillPreference, axe: 'good' as const } };
    const one = { ...sword, skillExpBonus: { ...sword.skillExpBonus, sword: 0, axe: 1 } };
    const three = { ...one, skillExpBonus: { ...one.skillExpBonus, axe: 3 } };
    expect(masteryAffinity(character, three)).toBeGreaterThan(masteryAffinity(character, one));
    expect(masteryAffinity({ ...character, skillPreference: { ...character.skillPreference, axe: 'bad' } }, three)).toBeLessThan(1);
    expect(masteryAffinity({ ...character, skillPreference: { ...character.skillPreference, axe: 'neutral' } }, three)).toBe(1);
  });

  it('favors Horse for Riding, Pegasus/Bau for Flying, Ornius for both, and armored classes for Heavy Armor', () => {
    const neutral = { ...unit, skillPreference: { ...unit.skillPreference, riding: 'neutral' as const, flying: 'neutral' as const, heavyArmor: 'neutral' as const } };
    const plain = { ...sword, skills: { ...sword.skills, heavyArmor: false }, skillExpBonus: { ...sword.skillExpBonus, heavyArmor: 0 } };
    const rider = { ...neutral, skillPreference: { ...neutral.skillPreference, riding: 'good' as const } };
    const flier = { ...neutral, skillPreference: { ...neutral.skillPreference, flying: 'good' as const } };
    const both = { ...rider, skillPreference: { ...rider.skillPreference, flying: 'good' as const } };
    expect(movementAffinity(rider, plain, 'Horse')).toBeGreaterThan(movementAffinity(rider, plain, 'Pegasus'));
    expect(movementAffinity(flier, plain, 'Pegasus')).toBeGreaterThan(movementAffinity(flier, plain, 'Horse'));
    expect(movementAffinity(flier, plain, 'Bau')).toBe(movementAffinity(flier, plain, 'Pegasus'));
    expect(movementAffinity(both, plain, 'Ornius')).toBeGreaterThan(movementAffinity(both, plain, 'Horse'));
    expect(movementAffinity(both, plain, 'Ornius')).toBeGreaterThan(movementAffinity(both, plain, 'Pegasus'));
    const armored = { ...plain, skills: { ...plain.skills, heavyArmor: true } };
    const armorUnit = { ...neutral, skillPreference: { ...neutral.skillPreference, heavyArmor: 'good' as const } };
    expect(movementAffinity(armorUnit, armored, 'None')).toBeGreaterThan(movementAffinity(armorUnit, plain, 'None'));
    expect(movementAffinity(neutral, plain, 'Horse')).toBe(1);
  });

  it('matches defensive and fast growth profiles, while magic boons choose Shaman versus Priest', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const named = (name: string) => classes.find((candidate) => candidate.name === name)!;
    const neutral = { ...unit, skillPreference: Object.fromEntries(Object.keys(unit.skillPreference).map((skill) => [skill, 'neutral'])) as Unit['skillPreference'] };
    const defensive = { ...neutral, str: 50, mag: 10, spd: 35, dex: 30, def: 50, res: 20 };
    const fast = { ...neutral, str: 35, mag: 10, spd: 50, dex: 30, def: 25, res: 20 };
    expect(growthAlignment(defensive, named('Armored Knight'))).toBeGreaterThan(growthAlignment(defensive, named('Myrmidon')));
    expect(classWeight(defensive, named('Armored Knight'), null, 'traditionalist', toGrowth(defensive)))
      .toBeGreaterThan(classWeight(defensive, named('Rogue'), null, 'traditionalist', toGrowth(defensive)));
    expect(classWeight(fast, named('Myrmidon'), null, 'traditionalist', toGrowth(fast)))
      .toBeGreaterThan(classWeight(fast, named('Armored Knight'), null, 'traditionalist', toGrowth(fast)));
    const mage = { ...neutral, str: 20, mag: 50, spd: 35, dex: 30, def: 15, res: 35 };
    const black = { ...mage, skillPreference: { ...mage.skillPreference, blackMagic: 'good' as const, whiteMagic: 'bad' as const } };
    const white = { ...mage, skillPreference: { ...mage.skillPreference, whiteMagic: 'good' as const, blackMagic: 'bad' as const } };
    expect(classWeight(black, named('Shaman'), null, 'traditionalist', toGrowth(black)))
      .toBeGreaterThan(classWeight(black, named('Priest'), null, 'traditionalist', toGrowth(black)));
    expect(classWeight(white, named('Priest'), null, 'traditionalist', toGrowth(white)))
      .toBeGreaterThan(classWeight(white, named('Shaman'), null, 'traditionalist', toGrowth(white)));
  });

  it('uses a normalized weighted draw and handles empty/invalid pools', () => {
    expect(weightedRandom([{ item: 'first', weight: 1 }, { item: 'second', weight: 3 }], () => 0.3)).toBe('second');
    expect(weightedRandom([], () => 0)).toBeNull();
    expect(weightedRandom([{ item: 'bad', weight: NaN }], () => 0)).toBeNull();
  });

  it('reproduces and resumes seeded randomness', () => {
    const first = seededRandom(123);
    const second = seededRandom(123);
    expect(Array.from({ length: 20 }, () => first.next())).toEqual(Array.from({ length: 20 }, () => second.next()));
    const resumed = seededRandom(first.state());
    expect(first.next()).toBe(resumed.next());
    expect(rollArchetype(() => 0)).toBe('traditionalist');
    expect(rollArchetype(() => 0.999)).toBe('wildcard');
  });

  const contextFor = (classes: UnitClass[]): ProgressionContext => ({ classes, mounts: [],
    canUseClass: () => true, unlockLevel: () => 1, mountTypeOfClass: () => 'None', growthUnit: (candidate) => candidate });

  it('uses the reached level for Charioteer and Elephant Rider growth gates', async () => {
    const classes = await firstValueFrom(api.getClasses());
    for (const name of ['Charioteer', 'Elephant Rider']) {
      const unitClass = classes.find((candidate) => candidate.name === name)!;
      const context = contextFor([unitClass]);
      for (const level of [34, 35, 44, 45]) {
        const start = createProgression(unit, 2, context, DEFAULT_PROGRESSION_CONFIG,
          { level: level - 1, unitClass, stats: toGrowth(null), allowClassChanges: false });
        expect(levelProgression(unit, start, context)!.growth)
          .withContext(`${name} Lv ${level}`).toEqual(levelUpGrowth(unit, unitClass, level, null, null));
      }
    }
  });

  it('uses standardized stat fit for opportunists rather than raw stat magnitudes', () => {
    const neutral = { ...unit, skillPreference: { ...unit.skillPreference, sword: 'neutral' as const, blackMagic: 'neutral' as const } };
    const stats = toGrowth({ str: 15, mag: 80 });
    const summary = { mean: 0, sd: 1, low: 0, high: 99, p10: 0, p25: 0, p75: 0, p90: 0 };
    const summaries = Object.fromEntries(Object.keys(stats).map((stat) => [stat, { ...summary, mean: stats[stat as keyof typeof stats], sd: 5 }])) as Record<keyof typeof stats, DistributionSummary>;
    summaries.str.mean = 5;
    summaries.mag.mean = 80;
    expect(classWeight(neutral, sword, null, 'opportunist', stats, summaries))
      .toBeGreaterThan(classWeight(neutral, magic, null, 'opportunist', stats, summaries));
  });

  it('applies growth before promoting, then floors and separate class modifiers', async () => {
    const base = (await firstValueFrom(api.getClasses()))[0];
    const promoted = { ...sword, str: 100, classFloorStats: { ...sword.classFloorStats, str: 30 }, bonusStats: { ...sword.bonusStats, str: 5 } };
    const context = contextFor([base, promoted]);
    const config = { ...DEFAULT_PROGRESSION_CONFIG, tiers: [{ ranks: ['Base' as const], gate: 1 },
      { ranks: ['Beginner' as const], gate: 2, promotion: { gateChance: 1 } }] };
    const initial = createProgression({ ...unit, str: 0 }, 2, context, config, { stats: toGrowth({ str: 5 }) });
    const result = levelProgression({ ...unit, str: 0 }, initial, context, config)!;
    expect(result.gains.str).toBe(0);
    expect(result.transitionGains.str).toBe(25);
    expect(result.state.stats.str).toBe(30);
    expect(result.state.modifiers.str).toBe(5);
    expect(levelProgression({ ...unit, str: 0 }, result.state, context, config)!.gains.str).toBe(1);
    expect(initial.stats.str).toBe(5);
  });

  it('doubles Charioteer mount stat bonuses in progression state', async () => {
    const chariot = (await firstValueFrom(api.getClasses())).find((entry) => entry.name === 'Charioteer')!;
    const mount = (await firstValueFrom(api.getMounts())).find((entry) => entry.name === 'Wild Horse')!;
    const context = contextFor([chariot]);
    const state = createProgression(unit, 20, context, DEFAULT_PROGRESSION_CONFIG,
      { unitClass: chariot, mount, bondLevel: 3 });
    expect(state.modifiers.dex).toBe(chariot.bonusStats.dex + 4);
  });

  const seedForRoll = (predicate: (roll: number) => boolean): number => {
    for (let seed = 0; seed < 1000; seed++) if (predicate(seededRandom(seed).next())) return seed;
    throw new Error('No test seed matched the requested roll.');
  };

  it('uses the configured 85% Beginner promotion chance at level 5 and can fail that roll', async () => {
    const base = (await firstValueFrom(api.getClasses()))[0];
    const context = contextFor([base, sword, magic]);
    const initial = createProgression(unit, 2, context, DEFAULT_PROGRESSION_CONFIG, { level: 4, unitClass: base });
    const success = levelProgression(unit, { ...initial, progressionRng: seedForRoll((roll) => roll < 0.85 && roll > 0.65) }, context)!;
    expect(success.change?.kind).toBe('promotion');
    expect(success.state.classId).not.toBe(base.id);
    expect(levelProgression(unit, { ...initial, progressionRng: seedForRoll((roll) => roll >= 0.85) }, context)!.change).toBeNull();
  });

  it('separates Divine at 60, gives early Divine a tiny weight, and protects it from downgrades', () => {
    const divine = { ...sword, rank: 'Divine' as const };
    expect(expectedTier(45)).toBe(4);
    expect(expectedTier(59)).toBe(4);
    expect(expectedTier(60)).toBe(5);
    expect(tierSelectionWeight(divine, 1, 5)).toBe(0.0001);
    expect(tierSelectionWeight(divine, 59, 5)).toBeGreaterThan(tierSelectionWeight(divine, 46, 5));
    expect(tierSelectionWeight(sword, 10, 5, DEFAULT_PROGRESSION_CONFIG, 5, 5)).toBe(0.0001);
    expect(tierSelectionWeight(sword, 75, 5, DEFAULT_PROGRESSION_CONFIG, 1, 5))
      .toBeLessThan(tierSelectionWeight(sword, 75, 5) / 1000);
  });

  it('increases reclass probability exponentially toward the next tier and recovers under-tier units', () => {
    const tiers = [1, 2, 3, 4, 5];
    const at = (level: number) => progressionChangeProbability(level, 6, 1, tiers);
    expect(at(18)).toBeGreaterThan(at(17));
    expect(at(19) - at(18)).toBeGreaterThan(at(18) - at(17));
    expect(progressionChangeProbability(40, 0, 1, tiers)).toBeGreaterThan(progressionChangeProbability(40, 0, 3, tiers));
  });

  it('changes multiple times between gates, resets tenure, and returns to used classes', () => {
    const context = contextFor([sword, magic]);
    const initial = createProgression(unit, 2, context, DEFAULT_PROGRESSION_CONFIG, { level: 9, unitClass: sword });
    const seed = seedForRoll((roll) => roll < 0.02);
    const first = levelProgression(unit, { ...initial, lastChangeLevel: 5, progressionRng: seed }, context)!;
    expect(first.change?.toId).toBe(magic.id);
    expect(first.state.lastChangeLevel).toBe(10);
    const rejection = seedForRoll((roll) => roll > 0.95);
    const one = levelProgression(unit, { ...first.state, progressionRng: rejection }, context)!;
    const two = levelProgression(unit, { ...one.state, progressionRng: rejection }, context)!;
    expect(one.change).toBeNull();
    expect(two.change).toBeNull();
    const returned = levelProgression(unit, { ...two.state, progressionRng: seed }, context)!;
    expect(returned.change?.toId).toBe(sword.id);
    expect(returned.state.lastChangeLevel).toBe(13);
    expect(returned.floors).toBeNull();
  });

  it('allows lower or higher tiers and changes after the final gate, excluding the active class', async () => {
    const base = (await firstValueFrom(api.getClasses()))[0];
    const master = { ...sword, id: 102, rank: 'Master' as const };
    const context = contextFor([base, sword, master]);
    const initial = createProgression(unit, 2, context, DEFAULT_PROGRESSION_CONFIG, { level: 98, unitClass: master });
    const seed = seedForRoll((roll) => roll < 0.4);
    const lowerContext = { ...context, canUseClass: (character: Unit, candidate: UnitClass) => candidate.id === sword.id };
    const lowerSeed = Array.from({ length: 1000 }, (_, index) => index).find((candidate) => {
      const random = seededRandom(candidate);
      random.next();
      return random.next() < 0.001;
    })!;
    expect(lowerSeed).toBeDefined();
    const lower = levelProgression(unit, { ...initial, lastChangeLevel: 1, progressionRng: lowerSeed }, lowerContext)!;
    expect(lower.change?.kind).toBe('lower');
    expect(lower.state.level).toBe(99);
    expect(lower.state.classId).toBe(sword.id);
    const higherContext = { ...context, canUseClass: (character: Unit, candidate: UnitClass) => candidate.id === master.id };
    const higher = levelProgression(unit, { ...initial, classId: base.id, lastChangeLevel: 1, progressionRng: seed }, higherContext)!;
    expect(higher.change?.kind).toBe('promotion');
    const onlyCurrent = contextFor([master]);
    expect(levelProgression(unit, { ...initial, lastChangeLevel: 1, progressionRng: seed }, onlyCurrent)!.change).toBeNull();
  });

  it('guarantees an actual higher-tier promotion by the configured deadline', async () => {
    const context = contextFor(await firstValueFrom(api.getClasses()));
    let state = createProgression(unit, 2, context);
    const firstClass = state.classId;
    const seed = seedForRoll((roll) => roll > 0.99);
    while (state.level < 6) {
      const row = levelProgression(unit, { ...state, progressionRng: seed }, context)!;
      expect(row.change).toBeNull();
      state = row.state;
    }
    expect(state.classId).toBe(firstClass);
    const promoted = levelProgression(unit, { ...state, progressionRng: seed }, context)!;
    expect(promoted.state.level).toBe(7);
    expect(promoted.change?.kind).toBe('promotion');
    expect(promoted.state.classId).not.toBe(firstClass);
    expect(promoted.state.lastPromotionLevel).toBe(7);
  });

  it('makes guaranteed promotion independent of equal/lower fallback classes', () => {
    const specialty = { ...sword, id: 105, rank: 'Speciality' as const };
    const context = contextFor([sword, magic, specialty]);
    const start = createProgression(unit, 3, context, DEFAULT_PROGRESSION_CONFIG, { level: 21, unitClass: sword });
    const result = levelProgression(unit, { ...start, progressionRng: seedForRoll((roll) => roll > 0.99) }, context)!;
    expect(result.change?.kind).toBe('promotion');
    expect(result.state.classId).toBe(specialty.id);
    expect(result.state.lastPromotionLevel).toBe(22);
  });

  it('uses a flat 5% Divine reclass probability regardless of level or tenure', () => {
    const divine = { ...sword, id: 103, rank: 'Divine' as const };
    const alternative = { ...magic, id: 104, rank: 'Divine' as const };
    const context = contextFor([divine, alternative]);
    const pass = seedForRoll((roll) => roll < 0.05);
    const fail = seedForRoll((roll) => roll > 0.05 && roll < 0.1);
    for (const level of [10, 60, 75, 98]) {
      const start = createProgression(unit, 3, context, DEFAULT_PROGRESSION_CONFIG, { level, unitClass: divine });
      const passing = levelProgression(unit, { ...start, lastChangeLevel: 1, progressionRng: pass }, context)!;
      expect(passing.change?.kind).toBe('lateral');
      expect(passing.state.classId).toBe(alternative.id);
      expect(passing.state.lastPromotionLevel).toBe(level);
      expect(levelProgression(unit, { ...start, lastChangeLevel: 1, progressionRng: fail }, context)!.change).toBeNull();
    }
  });

  it('resumes the same progression and isolates stat RNG from class selection draws', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const context = contextFor(classes);
    const initial = createProgression(unit, 37, context);
    const all = advanceProgression(unit, initial, 99, context);
    const part = advanceProgression(unit, initial, 30, context);
    expect(advanceProgression(unit, JSON.parse(JSON.stringify(part.state)), 99, context).state).toEqual(all.state);
    const altered = { ...initial, progressionRng: 12345 };
    expect(levelProgression(unit, altered, context)!.gains).toEqual(levelProgression(unit, initial, context)!.gains);
    expect(advanceProgression(unit, initial, 99, context, { ...DEFAULT_PROGRESSION_CONFIG, tierUnlockBonus: 0.1 }).state.growthRng)
      .toBe(all.state.growthRng);
    expect(levelProgression(unit, all.state, context)).toBeNull();
  });

  it('preserves imported builds and handles empty eligible pools', () => {
    const context = contextFor([sword, magic]);
    const imported = createProgression(unit, 1, context, DEFAULT_PROGRESSION_CONFIG,
      { level: 40, stats: toGrowth({ hp: 42, str: 25 }), unitClass: sword, allowClassChanges: false });
    const result = advanceProgression(unit, imported, 99, context);
    expect(result.state.classId).toBe(sword.id);
    expect(result.levels.every((row) => row.change === null)).toBeTrue();
    expect(imported.stats.hp).toBe(42);
    const empty = contextFor([]);
    expect(advanceProgression(unit, createProgression(unit, 1, empty), 99, empty).state.classId).toBeNull();
  });

  it('never selects Base again after leaving it', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const context = contextFor(classes);
    const initial = createProgression(unit, 17, context, DEFAULT_PROGRESSION_CONFIG, { level: 10, unitClass: sword });
    const history = advanceProgression(unit, initial, 99, context);
    expect(history.levels.every((row) => row.state.classId !== classes[0].id)).toBeTrue();
  });

  it('promotes through all five tiers rather than skipping to an arbitrary higher class', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const context = { ...contextFor(classes), canUseClass: (character: Unit, candidate: UnitClass) => api.canUseClass(character, candidate) };
    for (let seed = 0; seed < 40; seed++) {
      const initial = createProgression(unit, seed, context);
      const result = advanceProgression(unit, initial, 99, context);
      const promotions = result.levels.filter((row) => row.change?.kind === 'promotion');
      expect(promotions.length).toBeGreaterThanOrEqual(5);
      for (const row of promotions) {
        const before = classes.find((candidate) => candidate.id === row.change!.fromId)!;
        const after = classes.find((candidate) => candidate.id === row.change!.toId)!;
        expect(tierIndex(after)).toBe(tierIndex(before) + 1);
      }
      expect(new Set(promotions.map((row) => tierIndex(classes.find((candidate) => candidate.id === row.change!.toId)!))).size).toBe(5);
    }
  });

  it('prevents fallback reclasses immediately after a promotion', () => {
    const specialty = { ...sword, id: 105, rank: 'Speciality' as const };
    const context = contextFor([sword, magic, specialty]);
    const start = createProgression(unit, 4, context, DEFAULT_PROGRESSION_CONFIG, { level: 5, unitClass: sword });
    const result = levelProgression(unit, { ...start, progressionRng: seedForRoll((roll) => roll > 0.99) }, context)!;
    expect(result.change).toBeNull();
    expect(result.state.classId).toBe(sword.id);
  });

  it('persists early Divine protection through serialization and subsequent leveling', () => {
    const divine = { ...sword, id: 103, rank: 'Divine' as const };
    const context = contextFor([sword, magic, divine]);
    const initial = createProgression(unit, 93, context, DEFAULT_PROGRESSION_CONFIG, { level: 2, unitClass: divine });
    expect(initial.earlyPromotionTier).toBe(5);
    const restored = JSON.parse(JSON.stringify(initial));
    const result = advanceProgression(unit, restored, 99, context);
    expect(result.state.earlyPromotionTier).toBe(5);
    expect(result.state.classId).toBe(divine.id);
  });
});