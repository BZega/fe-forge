const fs = require('fs');
const path = require('path');
const Module = require('module');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const options = Object.fromEntries(process.argv.slice(2).map((argument) => {
  const [key, ...value] = argument.replace(/^--/, '').split('=');
  return [key, value.length ? value.join('=') : true];
}));

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('This utility is development-only.');
  const bundled = esbuild.buildSync({
    stdin: { resolveDir: root, contents: `
      import '@angular/compiler';
      export { firstValueFrom } from 'rxjs';
      export { GrowthDataService } from './src/app/services/growth-data.service';
      export * from './src/app/models/class-progression';
      export { STAT_KEYS, MAX_BASE_STATS } from './src/app/models/growth.models';
      export { classUnlockLevel } from './src/app/models/class-levels';
    ` },
    bundle: true, platform: 'node', format: 'cjs', write: false, tsconfig: path.join(root, 'tsconfig.json'),
  });
  const filename = path.join(__dirname, 'progression-simulation.cjs');
  const compiled = new Module(filename, module);
  compiled.paths = module.paths;
  compiled._compile(bundled.outputFiles[0].text, filename);
  const engine = compiled.exports;
  const config = engine.DEFAULT_PROGRESSION_CONFIG;
  const count = Number(options.count ?? 5000);
  const seed = Number(options.seed ?? 42);
  const targetLevel = Number(options.level ?? config.maxLevel);
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff
    || !Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > config.maxLevel) {
    throw new Error('Use positive --count, unsigned 32-bit --seed, and --level between 1 and 99.');
  }
  const api = new engine.GrowthDataService();
  const units = api.pickableUnits(await engine.firstValueFrom(api.getUnits()));
  const classes = await engine.firstValueFrom(api.getClasses());
  const mounts = await engine.firstValueFrom(api.getMounts());
  const context = { classes, mounts, canUseClass: (unit, candidate) => api.canUseClass(unit, candidate),
    unlockLevel: engine.classUnlockLevel, mountTypeOfClass: (name) => api.mountTypeOfClass(name),
    growthUnit: (unit) => api.withGrowthBonus(unit) };
  const random = engine.seededRandom(seed);
  const promotionLevels = config.tiers.map(() => []);
  const classesByCharacter = Object.create(null);
  const classesByArchetype = Object.create(null);
  const classesByLevelBand = Object.create(null);
  const level75Classes = Object.create(null);
  const lateGameTiers = Object.create(null);
  const archetypeCounts = Object.create(null);
  const changes = [];
  const promotionCounts = [];
  const completePathPromotions = [];
  const finalStats = Object.fromEntries(engine.STAT_KEYS.map((stat) => [stat, []]));
  const unconventionalByArchetype = Object.create(null);
  let unconventionalBuilds = 0;
  let invalidClassSelections = 0;
  let baseReclasses = 0;
  let divineLevelUps = 0;
  let divineReclasses = 0;
  const earlyPromotions = Object.create(null);
  const increment = (group, key, name) => {
    group[key] ??= Object.create(null);
    group[key][name] = (group[key][name] ?? 0) + 1;
  };
  const chooseFrequency = (unit, archetype, unitClass) => {
    if (!unitClass) return;
    increment(classesByCharacter, unit.name, unitClass.name);
    increment(classesByArchetype, archetype, unitClass.name);
    if (!api.canUseClass(unit, unitClass)) invalidClassSelections++;
  };

  for (let sample = 0; sample < count; sample++) {
    const unit = units[Math.floor(random.next() * units.length)];
    const initial = engine.createProgression(unit, Math.floor(random.next() * 4294967296), context);
    archetypeCounts[initial.archetype] = (archetypeCounts[initial.archetype] ?? 0) + 1;
    chooseFrequency(unit, initial.archetype, classes.find((candidate) => candidate.id === initial.classId));
    const result = engine.advanceProgression(unit, initial, targetLevel, context);
    let classChanges = 0;
    let upwardPromotions = 0;
    let unconventional = false;
    const promotedTiers = new Set();
    for (const row of result.levels) {
      const activeClass = classes.find((unitClass) => unitClass.id === row.activeClassId);
      if (activeClass?.rank === 'Divine') {
        divineLevelUps++;
        if (row.change) divineReclasses++;
      }
      if (!row.change) continue;
      classChanges++;
      if (row.change.kind === 'promotion') upwardPromotions++;
      const candidate = classes.find((unitClass) => unitClass.id === row.change.toId);
      const previous = classes.find((unitClass) => unitClass.id === row.change.fromId);
      chooseFrequency(unit, initial.archetype, candidate);
      const tier = engine.tierIndex(candidate, config);
      if (candidate.rank === 'Base') baseReclasses++;
      if (row.state.level < config.tiers[tier].gate) {
        const label = config.tiers[tier].ranks.join('/');
        earlyPromotions[label] = (earlyPromotions[label] ?? 0) + 1;
      }
      const levelBand = row.state.level >= 75 ? '75-99' : row.state.level >= 45 ? '45-74'
        : row.state.level >= 35 ? '35-44' : row.state.level >= 20 ? '20-34' : '1-19';
      increment(classesByLevelBand, levelBand, candidate.name);
      if (row.state.level === 75) level75Classes[candidate.name] = (level75Classes[candidate.name] ?? 0) + 1;
      if (row.state.level >= 75) {
        const label = config.tiers[tier].ranks.join('/');
        lateGameTiers[label] = (lateGameTiers[label] ?? 0) + 1;
      }
      if (row.change.kind === 'promotion' && !promotedTiers.has(tier)) {
        promotionLevels[tier].push(row.state.level);
        promotedTiers.add(tier);
      }
      const proficiencies = engine.classProficiencies(candidate).slice(0, 2);
      const bane = proficiencies.some((skill) => unit.skillPreference[skill] === 'bad');
      const specialized = previous && previous.rank !== 'Base';
      const switchedWeapon = specialized && engine.classWeapons(previous).length > 0
        && !engine.classWeapons(previous).some((skill) => engine.classWeapons(candidate).includes(skill));
      const switchedRole = specialized && engine.classRole(previous) !== engine.classRole(candidate);
      unconventional ||= bane || switchedWeapon || switchedRole;
    }
    if (unconventional) {
      unconventionalBuilds++;
      unconventionalByArchetype[initial.archetype] = (unconventionalByArchetype[initial.archetype] ?? 0) + 1;
    }
    changes.push(classChanges);
    promotionCounts.push(upwardPromotions);
    const initialClass = classes.find((candidate) => candidate.id === initial.classId);
    const fullPath = initialClass?.rank === 'Base' && config.tiers.slice(1).every((tier) =>
      classes.some((candidate) => tier.ranks.includes(candidate.rank) && api.canUseClass(unit, candidate)));
    if (fullPath && targetLevel >= Math.max(...config.tiers.slice(1).map((_, index) => engine.promotionWindow(index + 1).guaranteedLevel))) {
      completePathPromotions.push(upwardPromotions);
    }
    for (const stat of engine.STAT_KEYS) finalStats[stat].push(result.state.stats[stat]);
  }

  const summaryOf = (values) => {
    if (!values.length) return { samples: 0, mean: null, sd: null, min: null, max: null, p10: null, median: null, p90: null };
    const sorted = [...values].sort((first, second) => first - second);
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    const percentile = (percent) => sorted[Math.floor((sorted.length - 1) * percent)];
    return { samples: values.length, mean, sd: Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length),
      min: sorted[0], max: sorted.at(-1), p10: percentile(0.1), median: percentile(0.5), p90: percentile(0.9) };
  };
  const histogram = (values) => values.reduce((counts, value) => ({ ...counts, [value]: (counts[value] ?? 0) + 1 }), {});
  const concentrations = Object.entries(classesByCharacter).flatMap(([character, frequencies]) => {
    const total = Object.values(frequencies).reduce((sum, value) => sum + value, 0);
    const highest = Object.entries(frequencies).sort((first, second) => second[1] - first[1])[0];
    return total >= 20 && highest[1] / total > 0.7 ? [{ character, className: highest[0], fraction: highest[1] / total }] : [];
  });
  const warnings = [];
  if (invalidClassSelections) warnings.push(`${invalidClassSelections} class selections violated eligibility.`);
  if (unconventionalBuilds / count > 0.5) warnings.push('More than half of builds include a bane proficiency or specialization switch; review the intended unconventional-build frequency.');
  if (concentrations.length) warnings.push('Some characters concentrate over 70% of class selections in one class; fixed-class characters are expected to do this.');
  const report = {
    count, seed, targetLevel, config, pool: 'All pickable characters and all classes/mounts; spoiler settings are not applied.',
    selectionFrequencyIncludesInitialClass: true,
    promotionLevelsByTier: Object.fromEntries(config.tiers.map((tier, index) => [tier.ranks.join('/'), summaryOf(promotionLevels[index])])),
    classSelectionFrequencyByCharacter: classesByCharacter,
    classSelectionFrequencyByArchetype: classesByArchetype,
    classSelectionFrequencyByLevelBand: classesByLevelBand,
    classSelectionFrequencyAtLevel75: level75Classes,
    archetypeCounts, classChanges: { ...summaryOf(changes), histogram: histogram(changes) },
    upwardPromotions: { ...summaryOf(promotionCounts), histogram: histogram(promotionCounts) },
    completePathPromotions: { ...summaryOf(completePathPromotions),
      required: config.tiers.length - 1, belowMinimum: completePathPromotions.filter((value) => value < config.tiers.length - 1).length },
    unconventional: { count: unconventionalBuilds, frequency: unconventionalBuilds / count, byArchetype: unconventionalByArchetype,
      definition: 'At least one bane among primary/secondary proficiencies, or a weapon/role switch after leaving Base.' },
    finalStatDistributions: Object.fromEntries(engine.STAT_KEYS.map((stat) => [stat, { ...summaryOf(finalStats[stat]), histogram: histogram(finalStats[stat]) }])),
    statBasis: 'Base stats at the configured target level, including class floors; temporary modifiers are separate.',
    invalidClassSelections, baseReclasses, earlyPromotions,
    divineReclassing: { levelUps: divineLevelUps, reclasses: divineReclasses, frequency: divineReclasses / Math.max(1, divineLevelUps) },
    concentrationWarnings: concentrations, warnings,
  };
  if (options.output) fs.writeFileSync(path.resolve(String(options.output)), `${JSON.stringify(report, null, 2)}\n`);
  const selectionSummary = (frequencies) => {
    const samples = Object.values(frequencies).reduce((total, value) => total + value, 0);
    return { samples, frequencies: Object.fromEntries(Object.entries(frequencies).map(([name, value]) => [name, value / Math.max(1, samples)])) };
  };
  const at75 = selectionSummary(level75Classes);
  const late = selectionSummary(lateGameTiers);
  const output = options.summary ? { count, seed, targetLevel, promotionLevelsByTier: report.promotionLevelsByTier,
    archetypeCounts, averageClassChanges: report.classChanges.mean, unconventionalFrequency: report.unconventional.frequency,
    completePathPromotions: report.completePathPromotions,
    level75Selections: { samples: at75.samples, myrmidonFrequency: at75.frequencies['Myrmidon'] ?? 0 },
    lateGameTierSelections: late,
    invalidClassSelections, baseReclasses, earlyPromotions, divineReclassing: report.divineReclassing,
    finalStatMeans: Object.fromEntries(engine.STAT_KEYS.map((stat) => [stat, report.finalStatDistributions[stat].mean])), warnings } : report;
  console.log(JSON.stringify(output, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });