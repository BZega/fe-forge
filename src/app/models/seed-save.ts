import { DEFAULT_MOUNT_BOND_LEVEL, GrowthRates, SKILL_KEYS, SKILL_RANKS, SkillRanks, STAT_KEYS, StatKey, WEAPON_KEYS, WeaponKey, ZERO_GROWTH } from './growth.models';
import { BoosterCounts, boosterError, STAT_BOOSTERS, sumBoosters } from './stat-boosters';
import { isUniversalSpell, MAX_INVENTORY_ITEMS } from './equipment';
import { formatSeed, parseSeed } from './deterministic-growth';

export interface BoosterUseDto {
  row: number | null;
  counts: BoosterCounts;
}

export type StatValues = Record<StatKey, number | null>;

export const EMPTY_STATS: StatValues = {
  hp: null,
  str: null,
  mag: null,
  spd: null,
  dex: null,
  def: null,
  res: null,
  lck: null,
  cha: null,
};

export interface ComparatorSnapshot {
  classId: number | null;
  mountId: number | null;
  mountLevel: number;
  rows: GrowthRates[];
}

export interface ExamSnapshot {
  parentIndex: number;
  afterRowIndex: number | null;
  classId: number | null;
  chance: number;
  passed: boolean;
  reclass?: boolean;
  keepClass?: boolean;
}

export interface ReclassSnapshot {
  rowIndex: number;
  classId: number;
}

export interface MountChangeSnapshot {
  rowIndex: number;
  mountId: number | null;
  mountLevel: number;
}

export interface MountChangeDto {
  row: number;
  mount: string | null;
  mountLevel: number;
}

export interface InlineExamSnapshot {
  rowIndex: number;
  classId: number | null;
  chance: number;
  passed: boolean;
  keepClass?: boolean;
}

export interface ReclassDto {
  row: number;
  unitClass: string;
}

export interface InlineExamDto {
  row: number;
  unitClass: string | null;
  chance: number;
  passed: boolean;
  keepClass?: boolean;
}

export interface SectionSnapshot {
  boosters?: BoosterUseDto[];
  battalionId?: number | null;
  mountChanges?: MountChangeSnapshot[];
  equipment?: string[];
  exam: ExamSnapshot | null;
  classId: number | null;
  mountId: number | null;
  mountLevel: number;
  abilities: string[];
  weapon: WeaponKey | null;
  rows: GrowthRates[];
  reclasses: ReclassSnapshot[];
  exams: InlineExamSnapshot[];
  /** Experimental view: indices of rows predicted from the seed rather than recorded. */
  predictedRows?: number[];
  seedSearchSelectedRows?: number[];
  seedSearchIgnoredRows?: number[];
  seedSearchIgnoredExams?: number[];
  seedSearchIgnoredBranchExam?: true;
  comparators: ComparatorSnapshot[];
}

export interface SeedMapSnapshot {
  unitId: number | null;
  statsLevel: number | null;
  startStats: StatValues;
  availableClassIds: number[];
  loadout?: CharacterLoadout;
  skillRanks?: SkillRanks;
  rng?: DeterministicSettings;
  seedFound?: string;
  seedPopulated?: boolean;
  sections: SectionSnapshot[];
}

/**
 * Experimental Growth Mapper settings. The seed is the unit's persistent growth seed immediately before the
 * event at `slot` (the mapper's roll-slot index; the first mapped level-up is slot 0), or null until known.
 */
export interface DeterministicSettings {
  seed: number | null;
  slot: number;
  /** Level from which Part 3 rules apply; null while the unit is still in Parts 1–2. */
  part3Level: number | null;
  /** Legacy saved override; the experimental mapper uses the fixed Part 1–2 minimum. */
  minimumBeforePart3?: number;
  /** Legacy saved override; the experimental mapper uses the fixed Part 3 minimum. */
  minimumFromPart3?: number;
  source: 'manual' | 'search';
  isChecked?: boolean;
}

export function copyDeterministicSettings(settings: DeterministicSettings): DeterministicSettings {
  return { ...settings };
}

export interface CharacterLoadout {
  equipment: string[];
  inventory?: string[];
  equippedWeaponIndex?: number | null;
  spells?: string[];
  abilities: string[];
  combatArts: string[];
  combatArtUpgrades?: string[];
}

export function copyLoadout(loadout: CharacterLoadout): CharacterLoadout {
  return {
    equipment: [...loadout.equipment],
    ...(loadout.inventory ? { inventory: [...loadout.inventory] } : {}),
    ...(loadout.equippedWeaponIndex === undefined ? {} : { equippedWeaponIndex: loadout.equippedWeaponIndex }),
    ...(loadout.spells?.length ? { spells: [...loadout.spells] } : {}),
    abilities: [...loadout.abilities],
    combatArts: [...loadout.combatArts],
    ...(loadout.combatArtUpgrades?.length ? { combatArtUpgrades: [...loadout.combatArtUpgrades] } : {}),
  };
}

export interface ComparatorDto {
  unitClass: string | null;
  mount: string | null;
  mountLevel: number;
  rows: GrowthRates[];
}

export interface ExamDto {
  parent: number;
  afterRow: number | null;
  unitClass: string | null;
  chance: number;
  passed: boolean;
  reclass?: boolean;
  keepClass?: boolean;
}

export interface SectionDto {
  boosters?: BoosterUseDto[];
  battalion?: string | null;
  mountChanges?: MountChangeDto[];
  equipment?: string[];
  exam: ExamDto | null;
  unitClass: string | null;
  mount: string | null;
  mountLevel: number;
  abilities: string[];
  weapon: WeaponKey | null;
  rows: GrowthRates[];
  reclasses: ReclassDto[];
  exams: InlineExamDto[];
  predictedRows?: number[];
  seedSearchSelectedRows?: number[];
  seedSearchIgnoredRows?: number[];
  seedSearchIgnoredExams?: number[];
  seedSearchIgnoredBranchExam?: true;
  comparators: ComparatorDto[];
}

export interface SeedMapDto {
  unit: string | null;
  statsLevel: number | null;
  startStats: StatValues;
  availableClasses: string[];
  loadout?: CharacterLoadout;
  skillRanks?: SkillRanks;
  rng?: DeterministicSettings;
  seedFound?: string;
  seedPopulated?: boolean;
  sections: SectionDto[];
}

export interface SeedSaveV2 {
  version: 2;
  id: string;
  name: string;
  savedAt: string;
  seed: SeedMapDto;
}

export type SeedSave = SeedSaveV2;

export const CURRENT_SAVE_VERSION = 2;

export class IncompatibleSaveError extends Error {}

const RENAMED_UNITS: Readonly<Record<string, string>> = {
  Eshmel: 'Eshmel (M)',
};

function readUnitName(value: unknown): string | null {
  const name = readName(value);

  return name === null ? null : (RENAMED_UNITS[name] ?? name);
}

export function newSaveId(): string {
  return crypto.randomUUID();
}

export function migrateSave(raw: unknown): SeedSave {
  if (!isRecord(raw)) {
    return fail('the file is not a JSON object');
  }

  const header = {
    version: CURRENT_SAVE_VERSION,
    id: typeof raw['id'] === 'string' ? raw['id'] : newSaveId(),
    name: typeof raw['name'] === 'string' ? raw['name'] : 'Imported save',
    savedAt:
      typeof raw['savedAt'] === 'string'
        ? raw['savedAt']
        : new Date().toISOString(),
  } as const;

  if (raw['version'] === 1) {
    return { ...header, seed: fromVersion1(raw['seeds']) };
  }

  if (raw['version'] !== CURRENT_SAVE_VERSION) {
    return fail(`unsupported save version "${String(raw['version'])}"`);
  }

  return { ...header, seed: readSeedMap(raw['seed']) };
}

function fromVersion1(seeds: unknown): SeedMapDto {
  if (!Array.isArray(seeds) || seeds.length === 0) {
    return fail('it contains no seeds');
  }

  if (seeds.length > 1) {
    throw new IncompatibleSaveError(
      'This save uses the old multi-seed format, which the Growth Mapper no longer supports.',
    );
  }

  const seed = isRecord(seeds[0]) ? seeds[0] : {};

  return {
    unit: readUnitName(seed['unit']),
    statsLevel: fromFirstRowLevel(seed['startLevel']),
    startStats: { ...EMPTY_STATS },
    availableClasses: [],
    sections: [
      {
        exam: null,
        unitClass: readName(seed['unitClass']),
        mount: readName(seed['mount']),
        mountLevel: readMountLevel(seed['mountLevel']),
        abilities: [],
        weapon: null,
        rows: readRows(seed['rows']),
        reclasses: [],
        exams: [],
        comparators: readComparators(seed['comparators']),
      },
    ],
  };
}

function readSeedMap(raw: unknown): SeedMapDto {
  if (!isRecord(raw)) {
    return fail('it contains no seed');
  }

  const rawSections = raw['sections'];

  if (!Array.isArray(rawSections) || rawSections.length === 0) {
    return fail('the seed has no sections');
  }

  const sections: SectionDto[] = [];

  rawSections.forEach((entry, index) => {
    const section = isRecord(entry) ? entry : {};
    const exam = index === 0 ? null : readExam(section['exam'], sections);

    if (index > 0 && exam === null) {
      fail(`section ${index + 1} is missing its exam`);
    }

    const rows = readRows(section['rows']);
    const exams = readInlineExams(section['exams'], rows.length);
    const selectedRows = section['seedSearchSelectedRows'] === undefined
      ? undefined : readIgnoredSeedRows(section['seedSearchSelectedRows'], rows.length);
    const ignoredRows = section['seedSearchIgnoredRows'] === undefined
      ? undefined : readIgnoredSeedRows(section['seedSearchIgnoredRows'], rows.length);
    if (selectedRows?.some((row) => ignoredRows?.includes(row))) {
      fail('a seed search level cannot be both selected and ignored');
    }
    const ignoredExams = section['seedSearchIgnoredExams'] === undefined
      ? undefined : readIgnoredSeedRows(section['seedSearchIgnoredExams'], rows.length);
    if (ignoredExams?.some((row) => !exams.some((exam) => exam.row === row))) {
      fail('ignored seed exam does not exist');
    }
    if (section['seedSearchIgnoredBranchExam'] !== undefined
      && (section['seedSearchIgnoredBranchExam'] !== true || !exam || exam.reclass)) {
      fail('invalid ignored branch exam');
    }

    sections.push({
      exam,
      unitClass: readName(section['unitClass']),
      mount: readName(section['mount']),
      mountLevel: readMountLevel(section['mountLevel']),
      abilities: readNames(section['abilities']),
      equipment: readNames(section['equipment']),
      ...(section['battalion'] === undefined ? {} : { battalion: readName(section['battalion']) }),
      weapon: WEAPON_KEYS.find((weapon) => weapon === section['weapon']) ?? null,
      rows,
      ...(section['boosters'] === undefined ? {} : { boosters: readBoosters(section['boosters'], rows.length) }),
      ...(section['mountChanges'] === undefined ? {} : {
        mountChanges: readMountChanges(section['mountChanges'], rows.length),
      }),
      reclasses: readReclasses(section['reclasses'], rows.length),
      exams,
      ...(section['predictedRows'] === undefined ? {} : { predictedRows: readPredictedRows(section['predictedRows'], rows.length) }),
      ...(selectedRows === undefined ? {} : { seedSearchSelectedRows: selectedRows }),
      ...(ignoredRows === undefined ? {} : { seedSearchIgnoredRows: ignoredRows }),
      ...(ignoredExams === undefined ? {} : { seedSearchIgnoredExams: ignoredExams }),
      ...(section['seedSearchIgnoredBranchExam'] === true ? { seedSearchIgnoredBranchExam: true as const } : {}),
      comparators: readComparators(section['comparators']),
    });
  });

  const usage = (index: number, until: number | null): BoosterCounts => {
    const section = sections[index];
    return sumBoosters(
      section.exam ? usage(section.exam.parent, section.exam.afterRow) : {},
      ...(section.boosters ?? []).filter((entry) => entry.row === null || (until !== null && entry.row <= until)).map((entry) => entry.counts),
    );
  };
  sections.forEach((section, index) => {
    const error = boosterError(usage(index, section.rows.length - 1));
    if (error) fail(error);
  });

  const rng = raw['rng'] === undefined ? undefined : readDeterministicSettings(raw['rng']);
  const seedFound = raw['seedFound'] === undefined
    ? (rng?.seed == null ? '' : formatSeed(rng.seed)) : raw['seedFound'];
  const seedPopulated = raw['seedPopulated'] === undefined ? rng?.seed != null : raw['seedPopulated'];
  if (typeof seedFound !== 'string' || (seedFound !== '' && seedFound !== 'ERROR' && parseSeed(seedFound) === null)
    || typeof seedPopulated !== 'boolean'
    || (seedPopulated && (seedFound === '' || seedFound === 'ERROR' || rng?.seed == null || parseSeed(seedFound) !== rng.seed))
    || (!seedPopulated && rng?.seed != null)
    || (seedFound !== '' && seedFound !== 'ERROR' && !rng)) {
    return fail('invalid seed search state');
  }

  return {
    unit: readUnitName(raw['unit']),
    statsLevel:
      'statsLevel' in raw
        ? readLevel(raw['statsLevel'])
        : fromFirstRowLevel(raw['startLevel']),
    startStats: readStats(raw['startStats']),
    availableClasses: readNames(raw['availableClasses']),
    ...(raw['loadout'] === undefined ? {} : { loadout: readLoadout(raw['loadout']) }),
    ...(raw['skillRanks'] === undefined ? {} : { skillRanks: readSkillRanks(raw['skillRanks']) }),
    ...(rng ? { rng } : {}),
    seedFound,
    seedPopulated,
    sections,
  };
}

function readDeterministicSettings(raw: unknown): DeterministicSettings {
  const integer = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
  if (!isRecord(raw) || !(raw['seed'] === null || integer(raw['seed'], 0, 0xffffffff)) || !integer(raw['slot'], 0, Number.MAX_SAFE_INTEGER)
    || !(raw['part3Level'] === null || integer(raw['part3Level'], 1, 99))
    || !(raw['minimumBeforePart3'] === undefined || integer(raw['minimumBeforePart3'], 0, 9))
    || !(raw['minimumFromPart3'] === undefined || integer(raw['minimumFromPart3'], 0, 9))
    || !(raw['isChecked'] === undefined || typeof raw['isChecked'] === 'boolean')
    || (raw['source'] !== 'manual' && raw['source'] !== 'search')) {
    return fail('invalid experimental RNG settings');
  }
  return {
    seed: raw['seed'] as number | null,
    slot: raw['slot'] as number,
    part3Level: raw['part3Level'] as number | null,
    ...(raw['minimumBeforePart3'] === undefined ? {} : { minimumBeforePart3: raw['minimumBeforePart3'] as number }),
    ...(raw['minimumFromPart3'] === undefined ? {} : { minimumFromPart3: raw['minimumFromPart3'] as number }),
    ...(raw['isChecked'] === undefined ? {} : { isChecked: raw['isChecked'] as boolean }),
    source: raw['source'],
  };
}

function readSkillRanks(raw: unknown): SkillRanks {
  if (!isRecord(raw) || Array.isArray(raw) || Object.keys(raw).some((key) => !SKILL_KEYS.some((skill) => skill === key))) {
    return fail('invalid skill ranks');
  }
  const ranks: SkillRanks = {};
  for (const skill of SKILL_KEYS) {
    if (raw[skill] === undefined) continue;
    const rank = SKILL_RANKS.find((candidate) => candidate === raw[skill]);
    if (!rank) return fail(`invalid ${skill} rank`);
    ranks[skill] = rank;
  }
  return ranks;
}

function readLoadout(raw: unknown): CharacterLoadout {
  if (!isRecord(raw)) return fail('invalid character loadout');
  const names = (value: unknown) => {
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !entry.trim())) {
      return fail('invalid character loadout items');
    }
    return [...value] as string[];
  };
  const inventory = raw['inventory'] === undefined ? undefined : names(raw['inventory']);
  if (inventory && inventory.length > MAX_INVENTORY_ITEMS) {
    return fail('invalid character inventory');
  }
  const equippedWeaponIndex = raw['equippedWeaponIndex'];
  if (equippedWeaponIndex !== undefined && equippedWeaponIndex !== null &&
    (typeof equippedWeaponIndex !== 'number' || !Number.isInteger(equippedWeaponIndex) ||
      equippedWeaponIndex < 0 || !inventory || equippedWeaponIndex >= inventory.length)) {
    return fail('invalid equipped inventory weapon');
  }
  const spells = raw['spells'] === undefined ? undefined : names(raw['spells']);
  if (spells && (new Set(spells).size !== spells.length || spells.some((name) => !isUniversalSpell(name)))) {
    return fail('invalid character spells');
  }
  return {
    equipment: names(raw['equipment']),
    ...(inventory ? { inventory } : {}),
    ...(typeof equippedWeaponIndex === 'number' || equippedWeaponIndex === null ? { equippedWeaponIndex } : {}),
    ...(spells?.length ? { spells } : {}),
    abilities: names(raw['abilities']),
    combatArts: names(raw['combatArts']),
    ...(raw['combatArtUpgrades'] === undefined ? {} : { combatArtUpgrades: names(raw['combatArtUpgrades']) }),
  };
}

function readBoosters(raw: unknown, rowCount: number): BoosterUseDto[] {
  if (!Array.isArray(raw)) return fail('invalid stat booster uses');
  const seen = new Set<number | null>();
  return raw.map((entry) => {
    if (!isRecord(entry) || !isRecord(entry['counts'])) return fail('invalid stat booster counts');
    const row = entry['row'];
    if (row !== null && (typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row >= rowCount)) {
      return fail('stat boosters refer to a missing level');
    }
    if (seen.has(row)) return fail('duplicate stat booster level');
    seen.add(row);
    const counts: BoosterCounts = {};
    for (const { key } of STAT_BOOSTERS) {
      const value = entry['counts'][key];
      if (value !== undefined) {
        if (typeof value !== 'number') return fail('invalid stat booster count');
        counts[key] = value;
      }
    }
    const error = boosterError(counts);
    if (error) return fail(error);
    return { row, counts };
  });
}

function readNames(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.flatMap((name) => {
        const read = readName(name);
        return read === null ? [] : [read];
      })
    : [];
}

function fromFirstRowLevel(value: unknown): number | null {
  const level = readLevel(value);

  return level === null ? null : Math.max(1, level - 1);
}

function readStats(raw: unknown): StatValues {
  const stats = isRecord(raw) ? raw : {};
  const result = { ...EMPTY_STATS };

  for (const key of STAT_KEYS) {
    const value = stats[key];

    result[key] =
      typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
  }

  return result;
}

function readExam(raw: unknown, earlier: readonly SectionDto[]): ExamDto | null {
  if (!isRecord(raw)) {
    return null;
  }

  const parent = raw['parent'];
  const afterRow = raw['afterRow'];
  const chance = raw['chance'];
  const parentSection =
    typeof parent === 'number' && Number.isInteger(parent) ? earlier[parent] : undefined;

  if (!parentSection) {
    return fail('an exam points at a section that does not exist');
  }

  const validRow =
    afterRow === null ||
    (typeof afterRow === 'number' &&
      Number.isInteger(afterRow) &&
      afterRow >= 0 &&
      afterRow < parentSection.rows.length);

  if (!validRow) {
    return fail('an exam points at a level that does not exist');
  }

  if (typeof chance !== 'number' || !Number.isFinite(chance) || chance < 0 || chance > 100) {
    return fail('an exam has an invalid chance');
  }

  if (typeof raw['passed'] !== 'boolean') {
    return fail('an exam is missing its result');
  }

  return {
    parent: parent as number,
    afterRow: afterRow as number | null,
    unitClass: readName(raw['unitClass']),
    chance,
    passed: raw['passed'],
    ...(raw['reclass'] === true ? { reclass: true } : {}),
    ...(raw['keepClass'] === true && raw['passed'] ? { keepClass: true } : {}),
  };
}

function readComparators(raw: unknown): ComparatorDto[] {
  return Array.isArray(raw) ? raw.map(readComparator) : [];
}

function readInlineExams(raw: unknown, rowCount: number): InlineExamDto[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.flatMap((entry) => {
    if (!isRecord(entry)) {
      return [];
    }

    const { row, chance, passed } = entry;
    const valid =
      typeof row === 'number' && Number.isInteger(row) && row >= 0 && row < rowCount &&
      typeof chance === 'number' && Number.isFinite(chance) && chance >= 0 && chance <= 100 &&
      typeof passed === 'boolean';

    return valid
      ? [
          {
            row,
            unitClass: readName(entry['unitClass']),
            chance,
            passed,
            ...(entry['keepClass'] === true && passed ? { keepClass: true } : {}),
          },
        ]
      : [];
  });
}

function readReclasses(raw: unknown, rowCount: number): ReclassDto[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.flatMap((entry) => {
    const row = isRecord(entry) ? entry['row'] : undefined;
    const unitClass = isRecord(entry) ? readName(entry['unitClass']) : null;

    return typeof row === 'number' && Number.isInteger(row) && row >= 0 && row < rowCount && unitClass
      ? [{ row, unitClass }]
      : [];
  });
}

function readMountChanges(raw: unknown, rowCount: number): MountChangeDto[] {
  if (!Array.isArray(raw)) {
    return fail('mount changes must be a list');
  }

  const seen = new Set<number>();
  return raw.map((entry) => {
    if (!isRecord(entry)) {
      return fail('a mount change is not an object');
    }

    const { row, mount, mountLevel } = entry;
    if (typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row >= rowCount || seen.has(row)) {
      return fail('a mount change has an invalid or duplicate level');
    }
    if (mount !== null && (typeof mount !== 'string' || mount.length === 0)) {
      return fail('a mount change has an invalid mount');
    }
    if (typeof mountLevel !== 'number' || !Number.isInteger(mountLevel) || mountLevel < 1) {
      return fail('a mount change has an invalid bond level');
    }

    seen.add(row);
    return { row, mount, mountLevel };
  });
}

function readComparator(raw: unknown): ComparatorDto {
  const comparator = isRecord(raw) ? raw : {};

  return {
    unitClass: readName(comparator['unitClass']),
    mount: readName(comparator['mount']),
    mountLevel: readMountLevel(comparator['mountLevel']),
    rows: readRows(comparator['rows']),
  };
}

function readMountLevel(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? value
    : DEFAULT_MOUNT_BOND_LEVEL;
}

function readRows(raw: unknown): GrowthRates[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [{ ...ZERO_GROWTH }];
  }

  return raw.map(readMarks);
}

function readPredictedRows(raw: unknown, rowCount: number): number[] {
  if (!Array.isArray(raw)) {
    return fail('predicted rows must be a list');
  }
  return [...new Set(raw.filter((row): row is number => Number.isInteger(row) && row >= 0 && row < rowCount))].sort((a, b) => a - b);
}

function readIgnoredSeedRows(raw: unknown, rowCount: number): number[] {
  if (!Array.isArray(raw) || raw.some((row) => !Number.isInteger(row) || row < 0 || row >= rowCount)) {
    return fail('invalid ignored seed observations');
  }
  return [...new Set(raw as number[])].sort((a, b) => a - b);
}

function readMarks(raw: unknown): GrowthRates {
  const marks = isRecord(raw) ? raw : {};
  const result = { ...ZERO_GROWTH };

  for (const key of STAT_KEYS) {
    result[key] = marks[key] === 1 ? 1 : 0;
  }

  return result;
}

function readName(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readLevel(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function fail(reason: string): never {
  throw new Error(`This does not look like a Growth Mapper save — ${reason}.`);
}
