const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'src', 'app', 'data');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));

const writeIfChanged = (name, value) => {
  const filePath = path.join(DATA_DIR, name);
  const next = JSON.stringify(value) + '\n';
  const current = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  if (current !== next) {
    fs.writeFileSync(filePath, next, 'utf8');
  }
};

const units = readJson('units.json');
const classes = readJson('unit-classes.json');
const mounts = readJson('mounts.json');
const abilityIconDirectory = path.join(__dirname, '..', 'public', 'icons', 'abilities');
const abilityIcons = {};
for (const filename of fs.readdirSync(abilityIconDirectory).sort()) {
  if (filename === 'missing.svg') continue;
  const match = /^([a-z0-9]+(?:_[a-z0-9]+)*)\.(?:png|webp|svg|jpe?g|gif)$/.exec(filename);
  if (!match) throw new Error(`Invalid ability artwork filename: ${filename}`);
  if (abilityIcons[match[1]]) throw new Error(`Duplicate ability artwork: ${match[1]}`);
  abilityIcons[match[1]] = `icons/abilities/${filename}`;
}
const personalLevelAbilities = fs.readdirSync(path.join(DATA_DIR, 'recruitment'))
  .filter((name) => name.endsWith('.json'))
  .sort((a, b) => a.localeCompare(b))
  .map((name) => readJson(path.join('recruitment', name)))
  .filter((unit) => unit.LevelUpPersonalAbilities?.length)
  .map((unit) => ({
    name: unit.UnitId,
    abilities: unit.LevelUpPersonalAbilities
      .map(({ Name, Description, LevelAcquired }) => ({
        name: Name, description: Description, level: LevelAcquired,
      }))
      .sort((a, b) => a.level - b.level),
  }));

const unitStats = units.map(({
  id, name, origin, gender, canUseMounts,
  hp, str, mag, spd, dex, def, res, lck, cha, total,
}) => ({
  id, name, origin, gender, canUseMounts,
  hp, str, mag, spd, dex, def, res, lck, cha, total,
}));

const skillAbilityFields = Object.keys(units[0] ?? {})
  .filter((key) => key.endsWith('Ability') && key !== 'personalAbility');
const unitSkillAbilities = units.map((unit) => ({
  name: unit.name,
  ...Object.fromEntries(skillAbilityFields.map((field) => [field, unit[field]])),
}));

const spoilerCatalog = {
  units: units.map(({ name }) => name),
  classes: classes.map(({ name, rank }) => ({ name, rank })),
  mounts: mounts.filter((mount) => mount.type !== 'None').map(({ name }) => name),
};

writeIfChanged('unit-stats.json', unitStats);
writeIfChanged('unit-skill-abilities.json', unitSkillAbilities);
writeIfChanged('spoiler-catalog.json', spoilerCatalog);
writeIfChanged('personal-level-abilities.json', personalLevelAbilities);
writeIfChanged('ability-icons.json', abilityIcons);

console.log(
  `Data indexes: unit-stats=${unitStats.length} unit-skill-abilities=${unitSkillAbilities.length} spoiler-catalog=(units=${spoilerCatalog.units.length}, classes=${spoilerCatalog.classes.length}, mounts=${spoilerCatalog.mounts.length})`,
);
