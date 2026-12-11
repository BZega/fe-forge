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

console.log(
  `Data indexes: unit-stats=${unitStats.length} unit-skill-abilities=${unitSkillAbilities.length} spoiler-catalog=(units=${spoilerCatalog.units.length}, classes=${spoilerCatalog.classes.length}, mounts=${spoilerCatalog.mounts.length})`,
);
