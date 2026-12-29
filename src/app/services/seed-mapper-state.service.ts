import { inject, Injectable, signal } from '@angular/core';

import { DEFAULT_MOUNT_BOND_LEVEL, GrowthRates, MAX_BASE_STATS, MAX_EQUIPPED_ABILITIES, SKILL_KEYS, SKILL_RANKS, SkillKey, SkillRank, SkillRanks, STAT_KEYS, StatKey, WeaponKey, ZERO_GROWTH } from '../models/growth.models';
import { CharacterLoadout, copyDeterministicSettings, copyLoadout, DeterministicSettings, EMPTY_STATS, SeedMapSnapshot, StatValues } from '../models/seed-save';
import { formatSeed } from '../models/deterministic-growth';
import { GrowthDataService } from './growth-data.service';
import { equippedItems, equipmentWeapon } from '../models/equipment';
import { BoosterCounts, boosterError, sumBoosters } from '../models/stat-boosters';
import { upgradeSkillAbilities } from '../models/battle-loadout';

export interface SeedBoosterUse {
  rowId: number | null;
  counts: BoosterCounts;
}

export function boosterUsage(
  sections: readonly SeedSection[], section: SeedSection, untilRowId: number | null = section.rows.at(-1)?.id ?? null,
): BoosterCounts {
  const parent = section.exam && sections.find((entry) => entry.id === section.exam!.parentId);
  const inherited = parent ? boosterUsage(sections, parent, section.exam!.afterRowId) : {};
  const until = untilRowId === null ? -1 : section.rows.findIndex((row) => row.id === untilRowId);
  return sumBoosters(inherited, ...(section.boosters ?? [])
    .filter((entry) => entry.rowId === null || section.rows.some((row, index) => row.id === entry.rowId && index <= until))
    .map((entry) => entry.counts));
}

export interface SeedRow {
  id: number;
  marks: GrowthRates;
  reclassTo?: number;
  exam?: InlineExam;
  mount?: { mountId: number | null; mountLevel: number };
  /** Experimental view: marks filled from the deterministic seed rather than recorded. Editing a mark records the row. */
  predicted?: true;
  seedSearchSelectedLevel?: true;
  seedSearchIgnoredLevel?: true;
  seedSearchIgnoredExam?: true;
}

export interface IgnoredSeedEvent {
  sectionId: number;
  rowId: number | null;
  kind: 'level' | 'exam';
}

export interface SeedSearchLevelRef {
  sectionId: number;
  rowId: number;
}

/**
 * Predicted-row changes for one section: marks for rows that become or stay predicted, predicted rows to append,
 * rows to remove, and rows to reset to empty recorded rows.
 */
export interface PredictedRowsPlan {
  sectionId: number;
  marks: { rowId: number; marks: GrowthRates }[];
  append: GrowthRates[];
  remove: number[];
  clear: number[];
}

export interface SeedMarkUpdate {
  sectionId: number;
  rowId: number;
  marks: GrowthRates;
}

export interface InlineExam {
  classId: number | null;
  chance: number;
  passed: boolean;
  keepClass?: boolean;
}

export interface SeedComparator {
  id: number;
  classId: number | null;
  mountId: number | null;
  mountLevel: number;
  rows: SeedRow[];
}

export interface SeedExam {
  parentId: number;
  afterRowId: number | null;
  classId: number | null;
  chance: number;
  passed: boolean;
  reclass?: boolean;
  keepClass?: boolean;
}

export interface SeedSection {
  seedSearchIgnoredBranchExam?: true;
  boosters?: SeedBoosterUse[];
  battalionId?: number | null;
  equipment?: string[];
  id: number;
  exam: SeedExam | null;
  classId: number | null;
  mountId: number | null;
  mountLevel: number;
  abilities: string[];
  weapon: WeaponKey | null;
  rows: SeedRow[];
  comparators: SeedComparator[];
}

export interface SeedMap {
  unitId: number | null;
  statsLevel: number;
  startStats: StatValues;
  availableClassIds: number[];
  loadout?: CharacterLoadout;
  skillRanks?: SkillRanks;
  /** Experimental Growth Mapper seed; ignored by the standard views. */
  rng?: DeterministicSettings;
  seedFound: string;
  seedPopulated: boolean;
  sections: SeedSection[];
}

export function canSelectRecruitment(map: SeedMap): boolean {
  const section = map.sections[0];
  const row = section?.rows[0];
  return map.sections.length === 1 && !!section && !section.exam && section.rows.length === 1 && !!row
    && !row.exam && row.reclassTo === undefined && !row.mount
    && STAT_KEYS.every((stat) => row.marks[stat] === 0)
    && section.comparators.length === 0 && !section.boosters?.length;
}

export interface ExamDraft {
  classId: number;
  chance: number;
  passed: boolean;
  reclass?: boolean;
  keepClass?: boolean;
}

export function switchesClass(exam: { passed: boolean; keepClass?: boolean }): boolean {
  return exam.passed && !exam.keepClass;
}

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 99;
export const ALWAYS_AVAILABLE_CLASS = 'Noble/Commoner';

export function effectiveClassId(
  sections: readonly SeedSection[],
  section: SeedSection,
): number | null {
  const exam = section.exam;

  if (exam && !switchesClass(exam)) {
    const parent = sections.find((candidate) => candidate.id === exam.parentId);

    return parent ? classAtRow(sections, parent, exam.afterRowId) : null;
  }

  return exam ? (section.classId ?? exam.classId) : section.classId;
}

export function rowSwitchesTo(row: SeedRow): number | null {
  if (row.exam) {
    return switchesClass(row.exam) ? row.exam.classId : null;
  }

  return row.reclassTo ?? null;
}

export function classAtRow(
  sections: readonly SeedSection[],
  section: SeedSection,
  rowId: number | null,
): number | null {
  let classId = effectiveClassId(sections, section);

  if (rowId === null) {
    return classId;
  }

  for (const row of section.rows) {
    classId = rowSwitchesTo(row) ?? classId;

    if (row.id === rowId) {
      break;
    }
  }

  return classId;
}

export function mountAtRow(section: SeedSection, rowId: number | null): { mountId: number | null; mountLevel: number } {
  let mount = { mountId: section.mountId, mountLevel: section.mountLevel };

  if (rowId !== null) {
    for (const row of section.rows) {
      mount = row.mount ?? mount;
      if (row.id === rowId) {
        break;
      }
    }
  }

  return mount;
}

export function availableClassIds(
  map: SeedMap,
  section: SeedSection,
  always: readonly number[],
): Set<number> {
  const available = new Set<number>([...always, ...map.availableClassIds]);
  let current: SeedSection | undefined = section;
  let untilRowId: number | null | undefined;

  while (current) {
    const rows = untilRowId === null ? [] : current.rows;

    for (const row of rows) {
      if (row.exam?.passed && row.exam.classId !== null) {
        available.add(row.exam.classId);
      }

      if (untilRowId !== undefined && row.id === untilRowId) {
        break;
      }
    }

    const exam: SeedExam | null = current.exam;

    if (!exam) {
      break;
    }

    if (exam.passed && exam.classId !== null) {
      available.add(exam.classId);
    }

    untilRowId = exam.afterRowId;
    current = map.sections.find((candidate) => candidate.id === exam.parentId);
  }

  return available;
}

@Injectable({ providedIn: 'root' })
export class SeedMapperStateService {
  private nextSectionId = 1;
  private nextRowId = 1;
  private nextComparatorId = 1;

  private readonly api = inject(GrowthDataService);

  private alwaysAvailable: number[] = [];

  private readonly mapState = signal<SeedMap>(this.createMap());
  private readonly changes = signal(0);
  private readonly activeSave = signal<{ id: string; name: string } | null>(null);

  readonly seedMap = this.mapState.asReadonly();
  readonly changeCount = this.changes.asReadonly();
  readonly loadedSave = this.activeSave.asReadonly();

  constructor() {
    this.api
      .getClasses()
      .subscribe((classes) => {
        this.alwaysAvailable = classes
          .filter((unitClass) => unitClass.name === ALWAYS_AVAILABLE_CLASS)
          .map((unitClass) => unitClass.id);
        this.mapState.update((map) => fillDefaultClass(map, this.alwaysAvailable));
      });
  }

  get alwaysAvailableClassIds(): readonly number[] {
    return this.alwaysAvailable;
  }

  snapshot(): SeedMapSnapshot {
    const map = this.mapState();
    const indexOf = new Map(map.sections.map((section, index) => [section.id, index]));

    return {
      unitId: map.unitId,
      statsLevel: map.statsLevel,
      startStats: { ...map.startStats },
      ...(map.skillRanks ? { skillRanks: { ...map.skillRanks } } : {}),
      ...(map.rng ? { rng: copyDeterministicSettings(map.rng) } : {}),
      seedFound: map.seedFound,
      seedPopulated: map.seedPopulated,
      availableClassIds: [...map.availableClassIds],
      ...(map.loadout ? { loadout: copyLoadout(map.loadout) } : {}),
      sections: map.sections.map((section) => {
        const exam = section.exam;
        const parent = exam
          ? map.sections.find((candidate) => candidate.id === exam.parentId)
          : undefined;

        return {
          exam:
            exam && parent
              ? {
                  parentIndex: indexOf.get(parent.id) ?? 0,
                  afterRowIndex:
                    exam.afterRowId === null
                      ? null
                      : parent.rows.findIndex((row) => row.id === exam.afterRowId),
                  classId: exam.classId,
                  chance: exam.chance,
                  passed: exam.passed,
                  ...(exam.reclass ? { reclass: true } : {}),
                  ...(exam.keepClass ? { keepClass: true } : {}),
                }
              : null,
          classId: section.classId,
          mountId: section.mountId,
          mountLevel: section.mountLevel,
          abilities: [...section.abilities],
          equipment: [...(section.equipment ?? [])],
          ...(section.battalionId != null ? { battalionId: section.battalionId } : {}),
          weapon: section.weapon,
          rows: section.rows.map((row) => ({ ...row.marks })),
          ...(section.boosters?.length ? { boosters: section.boosters.map((entry) => ({
            row: entry.rowId === null ? null : section.rows.findIndex((row) => row.id === entry.rowId),
            counts: { ...entry.counts },
          })) } : {}),
          ...(section.rows.some((row) => row.mount) ? {
            mountChanges: section.rows.flatMap((row, rowIndex) => row.mount ? [{ rowIndex, ...row.mount }] : []),
          } : {}),
          reclasses: section.rows.flatMap((row, rowIndex) =>
            row.reclassTo === undefined ? [] : [{ rowIndex, classId: row.reclassTo }],
          ),
          exams: section.rows.flatMap((row, rowIndex) => (row.exam ? [{ rowIndex, ...row.exam }] : [])),
          ...(section.rows.some((row) => row.predicted) ? {
            predictedRows: section.rows.flatMap((row, rowIndex) => (row.predicted ? [rowIndex] : [])),
          } : {}),
          ...(section.rows.some((row) => row.seedSearchSelectedLevel) ? {
            seedSearchSelectedRows: section.rows.flatMap((row, index) => row.seedSearchSelectedLevel ? [index] : []),
          } : {}),
          ...(section.rows.some((row) => row.seedSearchIgnoredLevel) ? {
            seedSearchIgnoredRows: section.rows.flatMap((row, index) => row.seedSearchIgnoredLevel ? [index] : []),
          } : {}),
          ...(section.rows.some((row) => row.seedSearchIgnoredExam) ? {
            seedSearchIgnoredExams: section.rows.flatMap((row, index) => row.seedSearchIgnoredExam ? [index] : []),
          } : {}),
          ...(section.seedSearchIgnoredBranchExam ? { seedSearchIgnoredBranchExam: true as const } : {}),
          comparators: section.comparators.map((comparator) => ({
            classId: comparator.classId,
            mountId: comparator.mountId,
            mountLevel: comparator.mountLevel,
            rows: comparator.rows.map((row) => ({ ...row.marks })),
          })),
        };
      }),
    };
  }

  restore(snapshot: SeedMapSnapshot, save: { id: string; name: string } | null): void {
    const sections: SeedSection[] = [];

    for (const entry of snapshot.sections) {
      const rows = entry.rows.map((marks, rowIndex) => {
        const exam = entry.exams.find((candidate) => candidate.rowIndex === rowIndex);
        const mount = entry.mountChanges?.find((candidate) => candidate.rowIndex === rowIndex);

        return withExam(
          withReclass(
            {
              id: this.nextRowId++, marks: { ...marks },
              ...(mount ? { mount: { mountId: mount.mountId, mountLevel: mount.mountLevel } } : {}),
              ...(entry.predictedRows?.includes(rowIndex) ? { predicted: true as const } : {}),
              ...(entry.seedSearchSelectedRows?.includes(rowIndex) ? { seedSearchSelectedLevel: true as const } : {}),
              ...(entry.seedSearchIgnoredRows?.includes(rowIndex) ? { seedSearchIgnoredLevel: true as const } : {}),
              ...(entry.seedSearchIgnoredExams?.includes(rowIndex) ? { seedSearchIgnoredExam: true as const } : {}),
            },
            entry.reclasses.find((reclass) => reclass.rowIndex === rowIndex)?.classId ?? null,
          ),
          exam
            ? {
                classId: exam.classId,
                chance: exam.chance,
                passed: exam.passed,
                ...(exam.keepClass ? { keepClass: true } : {}),
              }
            : null,
        );
      });
      const parent = entry.exam ? sections[entry.exam.parentIndex] : undefined;

      sections.push({
        id: this.nextSectionId++,
        ...(entry.seedSearchIgnoredBranchExam ? { seedSearchIgnoredBranchExam: true as const } : {}),
        exam:
          entry.exam && parent
            ? {
                parentId: parent.id,
                afterRowId:
                  entry.exam.afterRowIndex === null
                    ? null
                    : (parent.rows[entry.exam.afterRowIndex]?.id ?? null),
                classId: entry.exam.classId,
                chance: entry.exam.chance,
                passed: entry.exam.passed,
                ...(entry.exam.reclass ? { reclass: true } : {}),
                ...(entry.exam.keepClass ? { keepClass: true } : {}),
              }
            : null,
        classId: entry.classId,
        mountId: entry.mountId,
        mountLevel: entry.mountLevel,
        abilities: [...entry.abilities],
        equipment: [...(entry.equipment ?? [])],
        ...(entry.battalionId != null ? { battalionId: entry.battalionId } : {}),
        weapon: entry.weapon,
        rows,
        ...(entry.boosters?.length ? { boosters: entry.boosters.map((use) => ({
          rowId: use.row === null ? null : rows[use.row].id, counts: { ...use.counts },
        })) } : {}),
        comparators: entry.comparators.map((comparator) => ({
          id: this.nextComparatorId++,
          classId: comparator.classId,
          mountId: comparator.mountId,
          mountLevel: comparator.mountLevel,
          rows: rows.map((row, index) => ({
            id: row.id,
            marks: { ...(comparator.rows[index] ?? ZERO_GROWTH) },
          })),
        })),
      });
    }

    const restored: SeedMap = {
      unitId: snapshot.unitId,
      statsLevel: snapshot.statsLevel ?? MIN_LEVEL,
      startStats: Object.fromEntries(STAT_KEYS.map((stat) => [stat, snapshot.startStats[stat] === null
        ? null : Math.min(MAX_BASE_STATS[stat], snapshot.startStats[stat]!)])) as SeedMap['startStats'],
      availableClassIds: [...snapshot.availableClassIds],
      ...(snapshot.skillRanks ? { skillRanks: { ...snapshot.skillRanks } } : {}),
      ...(snapshot.rng ? { rng: copyDeterministicSettings(snapshot.rng) } : {}),
      seedFound: snapshot.seedFound ?? (snapshot.rng?.seed == null ? '' : formatSeed(snapshot.rng.seed)),
      seedPopulated: snapshot.seedPopulated ?? (snapshot.rng?.seed != null),
      ...(snapshot.loadout ? { loadout: copyLoadout(snapshot.loadout) } : {}),
      sections: foldEndExams(sections),
    };

    this.mapState.set(
      sections.length > 0
        ? fillDefaultClass(this.includeUsedClasses(restored), this.alwaysAvailable)
        : this.createMap(),
    );
    this.activeSave.set(save);
    this.changes.set(0);
  }

  markSaved(save: { id: string; name: string }): void {
    this.activeSave.set(save);
    this.changes.set(0);
  }

  reset(): void {
    this.mapState.set(this.createMap());
    this.activeSave.set(null);
    this.changes.set(0);
  }

  forgetSave(): void {
    this.activeSave.set(null);
    this.changes.update((count) => Math.max(1, count));
  }

  setUnit(unitId: number | null): void {
    const unit = this.api.unitById(unitId);
    const usable = new Set(this.api.classesForUnit(unit).map((unitClass) => unitClass.id));
    const fixedClass = this.api.fixedClassForUnit(unit);

    this.mutate((map) => {
      const availableClassIds = map.availableClassIds.filter((id) => usable.has(id));
      if (fixedClass && !availableClassIds.includes(fixedClass.id)) availableClassIds.push(fixedClass.id);
      const lockExam = <T extends { classId: number | null; passed: boolean; keepClass?: boolean }>(exam: T): T => ({
        ...exam,
        classId: fixedClass!.id,
        ...(exam.passed ? { keepClass: true } : {}),
      });
      const sections = fixedClass ? map.sections.map((section) => ({
        ...section,
        classId: fixedClass.id,
        mountId: null,
        mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
        exam: section.exam ? lockExam(section.exam) : null,
        rows: section.rows.map((row) => {
          const { reclassTo: _reclassTo, mount: _mount, ...rest } = row;
          return { ...rest, ...(row.exam ? { exam: lockExam(row.exam) } : {}) };
        }),
        comparators: section.comparators.map((comparator) => ({
          ...comparator,
          classId: fixedClass.id,
          mountId: null,
          mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
          rows: comparator.rows.map((row) => {
            const { reclassTo: _reclassTo, mount: _mount, ...rest } = row;
            return { ...rest, ...(row.exam ? { exam: lockExam(row.exam) } : {}) };
          }),
        })),
      })) : map.sections;
      return { ...map, unitId, availableClassIds, sections };
    });
  }

  setRecruitmentStart(start: {
    unitId: number;
    classId: number;
    level: number;
    stats: GrowthRates;
    skillRanks: SkillRanks;
    loadout: CharacterLoadout;
  }): void {
    const unit = this.api.unitById(start.unitId);
    if (this.activeSave() || !canSelectRecruitment(this.mapState())
      || !unit || !this.api.classesForUnit(unit).some((unitClass) => unitClass.id === start.classId)) {
      throw new Error('Recruitment can only be applied to an unstarted growth map with a valid class.');
    }

    this.mutate((map) => ({
      ...map,
      unitId: start.unitId,
      statsLevel: start.level,
      startStats: { ...start.stats },
      availableClassIds: this.alwaysAvailable.includes(start.classId) ? [] : [start.classId],
      skillRanks: { ...start.skillRanks },
      loadout: copyLoadout(start.loadout),
      sections: map.sections.map((section) => ({
        ...section,
        classId: start.classId,
        mountId: null,
        mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
        battalionId: null,
        equipment: [],
        abilities: [],
        weapon: null,
      })),
    }));
  }

  setStatsLevel(level: number | null): void {
    const clamped =
      level === null || Number.isNaN(level)
        ? MIN_LEVEL
        : Math.min(MAX_LEVEL - 1, Math.max(MIN_LEVEL, Math.round(level)));

    this.mutate((map) => ({ ...map, statsLevel: clamped }));
  }

  addAvailableClass(classId: number): void {
    if (
      this.alwaysAvailable.includes(classId) ||
      this.mapState().availableClassIds.includes(classId)
    ) {
      return;
    }

    this.mutate((map) => ({
      ...map,
      availableClassIds: [...map.availableClassIds, classId],
    }));
  }

  removeAvailableClass(classId: number): void {
    this.mutate((map) => ({
      ...map,
      availableClassIds: map.availableClassIds.filter((id) => id !== classId),
    }));
  }

  setStartStat(stat: StatKey, value: number | null): void {
    const cleaned =
      value === null || !Number.isFinite(value) ? null : Math.min(MAX_BASE_STATS[stat], Math.max(0, Math.round(value)));

    this.mutate((map) => ({
      ...map,
      startStats: { ...map.startStats, [stat]: cleaned },
    }));
  }

  setStartStats(stats: GrowthRates): void {
    this.mutate((map) => ({
      ...map,
      startStats: Object.fromEntries(STAT_KEYS.map((stat) => [stat, Math.min(MAX_BASE_STATS[stat], Math.max(0, Math.round(stats[stat])))])) as SeedMap['startStats'],
    }));
  }

  setClass(sectionId: number, classId: number | null): void {
    const section = this.mapState().sections.find((entry) => entry.id === sectionId);
    if (classId !== null && section && !section.exam) {
      this.addAvailableClass(classId);
    }
    this.patch(sectionId, (section) => {
      if (!section.exam) {
        return { ...section, classId };
      }

      return switchesClass(section.exam)
        ? { ...section, classId: passedExamClass(classId, section.exam.classId) }
        : section;
    });
  }

  setMount(sectionId: number, mountId: number | null): void {
    this.patch(sectionId, (section) => ({ ...section, mountId }));
  }

  setBattalion(sectionId: number, battalionId: number | null): void {
    this.patch(sectionId, (section) => ({ ...section, battalionId }));
  }

  setAbilities(sectionId: number, abilities: readonly string[]): void {
    if (this.mapState().loadout) {
      this.setCharacterLoadout(sectionId, { abilities: [...new Set(abilities)].slice(0, MAX_EQUIPPED_ABILITIES) });
      return;
    }
    this.patch(sectionId, (section) => ({
      ...section,
      abilities: [...new Set(abilities)].slice(0, MAX_EQUIPPED_ABILITIES),
    }));
  }

  setEquipment(sectionId: number, names: readonly string[]): void {
    const equipment = equippedItems(names).map((item) => item.Name);
    if (this.mapState().loadout) {
      this.setCharacterLoadout(sectionId, { equipment });
      return;
    }
    this.patch(sectionId, (section) => ({ ...section, equipment, weapon: equipmentWeapon(equipment) }));
  }

  setCharacterLoadout(sectionId: number, change: Partial<CharacterLoadout>): void {
    const section = this.mapState().sections.find((entry) => entry.id === sectionId);
    if (!section) throw new Error('Cannot update the loadout of a missing timeline.');
    this.mutate((map) => {
      const inventory = change.inventory ?? map.loadout?.inventory;
      const spells = change.spells ?? map.loadout?.spells;
      const combatArtUpgrades = change.combatArtUpgrades ?? map.loadout?.combatArtUpgrades;
      const weaponIndex = change.equippedWeaponIndex !== undefined
        ? change.equippedWeaponIndex : map.loadout?.equippedWeaponIndex;
      return {
        ...map,
        loadout: {
          equipment: [...(change.equipment ?? map.loadout?.equipment ?? section.equipment ?? [])],
          ...(inventory ? { inventory: [...inventory] } : {}),
          ...(weaponIndex === undefined ? {} : { equippedWeaponIndex:
            weaponIndex !== null && inventory?.[weaponIndex] ? weaponIndex : null }),
          ...(spells?.length ? { spells: [...spells] } : {}),
          abilities: upgradeSkillAbilities(this.api.unitById(map.unitId)?.name ?? '',
            change.abilities ?? map.loadout?.abilities ?? section.abilities, map.skillRanks ?? {}),
          combatArts: [...(change.combatArts ?? map.loadout?.combatArts ?? [])],
          ...(combatArtUpgrades?.length ? { combatArtUpgrades: [...combatArtUpgrades] } : {}),
        },
      };
    });
  }

  /** Sets or clears the experimental seed settings. Counts as an unsaved change like any other edit. */
  setDeterministicSettings(settings: DeterministicSettings | null): void {
    this.mutate((map) => {
      const { rng: _, ...rest } = map;
      const seedChanged = (map.rng?.seed ?? null) !== (settings?.seed ?? null);
      return {
        ...rest,
        ...(settings ? { rng: copyDeterministicSettings(settings) } : {}),
        ...(seedChanged ? {
          seedFound: settings?.seed == null ? '' : formatSeed(settings.seed),
          seedPopulated: settings?.seed != null,
        } : {}),
      };
    });
  }

  setSeedSearchState(seedFound: string, seedPopulated: boolean): void {
    if (this.mapState().seedFound === seedFound && this.mapState().seedPopulated === seedPopulated) return;
    this.mapState.update((map) => ({ ...map, seedFound, seedPopulated }));
  }

  setSeedSearchCandidate(seedFound: string, settings: DeterministicSettings): void {
    this.mapState.update((map) => ({
      ...map, rng: copyDeterministicSettings(settings), seedFound, seedPopulated: false,
    }));
  }

  setSeedSearchSelection(levels: readonly SeedSearchLevelRef[], selected: readonly SeedSearchLevelRef[]): void {
    const key = (level: SeedSearchLevelRef) => `${level.sectionId}:${level.rowId}`;
    const offered = new Set(levels.map(key));
    const chosen = new Set(selected.map(key));
    this.mapState.update((map) => ({
      ...map,
      sections: map.sections.map((section) => ({
        ...section,
        rows: section.rows.map((row) => {
          const id = key({ sectionId: section.id, rowId: row.id });
          if (!offered.has(id)) return row;
          const { seedSearchSelectedLevel: _, seedSearchIgnoredLevel: __, ...rest } = row;
          return { ...rest, ...(chosen.has(id) ? { seedSearchSelectedLevel: true as const } : { seedSearchIgnoredLevel: true as const }) };
        }),
      })),
    }));
  }

  addSeedSearchLevels(levels: readonly SeedSearchLevelRef[]): void {
    const keys = new Set(levels.map((level) => `${level.sectionId}:${level.rowId}`));
    if (!keys.size) return;
    this.mapState.update((map) => ({
      ...map,
      sections: map.sections.map((section) => ({
        ...section,
        rows: section.rows.map((row) => keys.has(`${section.id}:${row.id}`) && !row.seedSearchSelectedLevel && !row.seedSearchIgnoredLevel
          ? { ...row, seedSearchSelectedLevel: true as const }
          : row),
      })),
    }));
  }

  clearSeedSearchSelection(): void {
    const map = this.mapState();
    if (!map.sections.some((section) => section.seedSearchIgnoredBranchExam
      || section.rows.some((row) => row.seedSearchSelectedLevel || row.seedSearchIgnoredLevel || row.seedSearchIgnoredExam))) return;
    this.mapState.update((current) => ({
      ...current,
      sections: current.sections.map((section) => {
        const { seedSearchIgnoredBranchExam: _, ...rest } = section;
        return {
          ...rest,
          rows: section.rows.map((row) => {
            const { seedSearchSelectedLevel: __, seedSearchIgnoredLevel: ___, seedSearchIgnoredExam: ____, ...remaining } = row;
            return remaining;
          }),
        };
      }),
    }));
  }

  ignoreSeedEvents(events: readonly IgnoredSeedEvent[]): void {
    const keys = new Set(events.map((event) => `${event.kind}:${event.sectionId}:${event.rowId ?? 'branch'}`));
    this.mutate((map) => ({
      ...map,
      sections: map.sections.map((section) => ({
        ...section,
        ...(keys.has(`exam:${section.id}:branch`) ? { seedSearchIgnoredBranchExam: true as const } : {}),
        rows: section.rows.map((row) => ({
          ...row,
          ...(keys.has(`level:${section.id}:${row.id}`) ? { seedSearchIgnoredLevel: true as const } : {}),
          ...(keys.has(`exam:${section.id}:${row.id}`) ? { seedSearchIgnoredExam: true as const } : {}),
        })),
      })),
    }));
  }

  setSkillRank(skill: SkillKey, rank: SkillRank): void {
    if (!SKILL_KEYS.includes(skill) || !SKILL_RANKS.includes(rank)) throw new Error('Invalid skill rank.');
    this.mutate((map) => {
      const skillRanks = { ...map.skillRanks, [skill]: rank };
      const unitName = this.api.unitById(map.unitId)?.name ?? '';
      return {
        ...map,
        skillRanks,
        ...(map.loadout ? { loadout: { ...map.loadout,
          abilities: upgradeSkillAbilities(unitName, map.loadout.abilities, skillRanks) } } : {}),
        sections: map.sections.map((section) => ({ ...section,
          abilities: upgradeSkillAbilities(unitName, section.abilities, skillRanks) })),
      };
    });
  }

  setMountLevel(sectionId: number, mountLevel: number): void {
    this.patch(sectionId, (section) => ({ ...section, mountLevel }));
  }

  setRowMount(sectionId: number, rowId: number, mountId: number | null, mountLevel: number): void {
    this.patch(sectionId, (section) => ({
      ...section,
      rows: section.rows.map((row) => row.id === rowId ? { ...row, mount: { mountId, mountLevel } } : row),
    }));
  }

  clearRowMount(sectionId: number, rowId: number): void {
    this.patch(sectionId, (section) => ({
      ...section,
      rows: section.rows.map((row) => {
        if (row.id !== rowId) {
          return row;
        }
        const { mount: _, ...rest } = row;
        return rest;
      }),
    }));
  }

  addLevel(sectionId: number): void {
    this.patch(sectionId, (section) => {
      const row = this.createRow();

      return {
        ...section,
        rows: [...section.rows, row],
        comparators: section.comparators.map((comparator) => ({
          ...comparator,
          rows: [...comparator.rows, { id: row.id, marks: { ...ZERO_GROWTH } }],
        })),
      };
    });
  }

  addLevels(sectionId: number, marks: readonly GrowthRates[], shared: readonly SeedMarkUpdate[]): void {
    const rows = marks.map((marks) => ({ ...this.createRow(), marks: { ...marks } }));
    const updates = new Map<number, Map<number, GrowthRates>>();
    for (const update of shared) {
      const section = updates.get(update.sectionId) ?? new Map<number, GrowthRates>();
      section.set(update.rowId, update.marks);
      updates.set(update.sectionId, section);
    }
    this.mutate((map) => ({
      ...map,
      sections: map.sections.map((section) => ({
        ...section,
        rows: [
          ...section.rows.map((row) => {
            const marks = updates.get(section.id)?.get(row.id);
            return marks ? { ...recordedRow(row), marks: { ...marks } } : row;
          }),
          ...(section.id === sectionId ? rows : []),
        ],
        comparators: section.id === sectionId ? section.comparators.map((comparator) => ({
          ...comparator,
          rows: [...comparator.rows, ...rows.map((row) => ({ id: row.id, marks: { ...ZERO_GROWTH } }))],
        })) : section.comparators,
      })),
    }));
  }

  /** Experimental view: keeps predicted rows in line with the deterministic seed. */
  applyPredictedRows(plans: readonly PredictedRowsPlan[]): void {
    if (plans.length === 0) return;
    const bySection = new Map(plans.map((plan) => [plan.sectionId, plan]));
    this.mutate((map) => ({
      ...map,
      sections: map.sections.map((section) => {
        const plan = bySection.get(section.id);
        if (!plan) return section;
        const marks = new Map(plan.marks.map((update) => [update.rowId, update.marks]));
        const remove = new Set(plan.remove);
        const clear = new Set(plan.clear);
        const added: SeedRow[] = plan.append.map((entry) => ({ ...this.createRow(), marks: { ...entry }, predicted: true }));
        return {
          ...section,
          rows: [
            ...section.rows
              .filter((row) => !remove.has(row.id))
              .map((row) => {
                if (clear.has(row.id)) return { ...recordedRow(row), marks: { ...ZERO_GROWTH } };
                const next = marks.get(row.id);
                return next ? { ...row, marks: { ...next }, predicted: true as const } : row;
              }),
            ...added,
          ],
          ...(section.boosters && remove.size ? { boosters: section.boosters.filter((entry) => entry.rowId === null || !remove.has(entry.rowId)) } : {}),
          comparators: section.comparators.map((comparator) => ({
            ...comparator,
            rows: [
              ...comparator.rows.filter((row) => !remove.has(row.id)),
              ...added.map((row) => ({ id: row.id, marks: { ...ZERO_GROWTH } })),
            ],
          })),
        };
      }),
    }));
  }

  removeLevel(sectionId: number, rowId: number): void {
    if (this.isBranchRow(sectionId, rowId)) {
      return;
    }

    this.patch(sectionId, (section) =>
      section.rows.length <= 1
        ? section
        : {
            ...section,
            rows: section.rows.filter((row) => row.id !== rowId),
            boosters: section.boosters?.filter((entry) => entry.rowId !== rowId),
            comparators: section.comparators.map((comparator) => ({
              ...comparator,
              rows: comparator.rows.filter((row) => row.id !== rowId),
            })),
          },
    );
  }

  toggleStat(sectionId: number, rowId: number, stat: StatKey): void {
    this.patch(sectionId, (section) => ({
      ...section,
      rows: toggle(section.rows, rowId, stat),
    }));
  }

  setBoosters(sectionId: number, boosters: readonly SeedBoosterUse[]): string | null {
    const section = this.mapState().sections.find((entry) => entry.id === sectionId);
    if (!section) return 'This timeline no longer exists. Reopen stat boosters.';
    const rowIds = new Set<number | null>();
    for (const use of boosters) {
      if (rowIds.has(use.rowId) || (use.rowId !== null && !section.rows.some((row) => row.id === use.rowId))) {
        return 'The booster level no longer exists. Reopen stat boosters.';
      }
      rowIds.add(use.rowId);
      const error = boosterError(use.counts);
      if (error) return error;
    }
    const sections = this.mapState().sections.map((entry) => entry.id === sectionId ? { ...entry, boosters: [...boosters] } : entry);
    for (const entry of sections) {
      const error = boosterError(boosterUsage(sections, entry));
      if (error) return `${error} Check uses inherited by other branches.`;
    }
    this.patch(sectionId, (entry) => ({ ...entry, boosters: boosters.map((use) => ({ ...use, counts: { ...use.counts } })) }));
    return null;
  }

  setMarks(targets: readonly { sectionId: number; rowId: number }[], stat: StatKey, value: number): void {
    const bySection = new Map<number, Set<number>>();

    for (const { sectionId, rowId } of targets) {
      bySection.set(sectionId, (bySection.get(sectionId) ?? new Set()).add(rowId));
    }

    this.mutate((map) => ({
      ...map,
      sections: map.sections.map((section) => {
        const rowIds = bySection.get(section.id);

        return rowIds
          ? {
              ...section,
              rows: section.rows.map((row) =>
                rowIds.has(row.id) ? { ...recordedRow(row), marks: { ...row.marks, [stat]: value } } : row,
              ),
            }
          : section;
      }),
    }));
  }

  setReclass(sectionId: number, rowId: number, classId: number | null): void {
    this.patch(sectionId, (section) => ({
      ...section,
      rows: section.rows.map((row) =>
        row.id === rowId ? withReclass(withExam(row, null), classId) : row,
      ),
    }));
  }

  addReclassLevel(sectionId: number, classId: number): void {
    this.addLevel(sectionId);

    const rowId = this.mapState().sections.find((section) => section.id === sectionId)?.rows.at(-1)?.id;

    if (rowId !== undefined) {
      this.setReclass(sectionId, rowId, classId);
    }
  }

  setInlineExam(sectionId: number, rowId: number, exam: InlineExam | null): void {
    this.patch(sectionId, (section) => ({
      ...section,
      rows: section.rows.map((row) =>
        row.id === rowId ? withExam(withReclass(row, null), exam) : row,
      ),
    }));
  }

  addExamLevel(sectionId: number, exam: InlineExam): void {
    this.addLevel(sectionId);

    const rowId = this.mapState().sections.find((section) => section.id === sectionId)?.rows.at(-1)?.id;

    if (rowId !== undefined) {
      this.setInlineExam(sectionId, rowId, exam);
    }
  }

  addComparator(sectionId: number): void {
    this.patch(sectionId, (section) => ({
      ...section,
      comparators: [
        ...section.comparators,
        {
          id: this.nextComparatorId++,
          classId: null,
          mountId: null,
          mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
          rows: section.rows.map((row) => ({
            id: row.id,
            marks: { ...ZERO_GROWTH },
          })),
        },
      ],
    }));
  }

  removeComparator(sectionId: number, comparatorId: number): void {
    this.patch(sectionId, (section) => ({
      ...section,
      comparators: section.comparators.filter((c) => c.id !== comparatorId),
    }));
  }

  setComparatorClass(
    sectionId: number,
    comparatorId: number,
    classId: number | null,
  ): void {
    this.patchComparator(sectionId, comparatorId, (comparator) => ({
      ...comparator,
      classId,
      mountId: null,
      mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
    }));
  }

  setComparatorMount(
    sectionId: number,
    comparatorId: number,
    mountId: number | null,
  ): void {
    this.patchComparator(sectionId, comparatorId, (comparator) => ({
      ...comparator,
      mountId,
    }));
  }

  setComparatorMountLevel(sectionId: number, comparatorId: number, mountLevel: number): void {
    this.patchComparator(sectionId, comparatorId, (comparator) => ({
      ...comparator,
      mountLevel,
    }));
  }

  toggleComparatorStat(
    sectionId: number,
    comparatorId: number,
    rowId: number,
    stat: StatKey,
  ): void {
    this.patchComparator(sectionId, comparatorId, (comparator) => ({
      ...comparator,
      rows: toggle(comparator.rows, rowId, stat),
    }));
  }

  addExam(parentId: number, afterRowId: number | null, draft: ExamDraft): number | null {
    const parent = this.mapState().sections.find((section) => section.id === parentId);

    if (!parent || this.hasExamAfter(parentId, afterRowId)) {
      return null;
    }

    const switches = switchesClass(draft);
    const section: SeedSection = {
      id: this.nextSectionId++,
      exam: {
        parentId,
        afterRowId,
        classId: draft.classId,
        chance: draft.chance,
        passed: draft.passed,
        ...(draft.passed && draft.keepClass ? { keepClass: true } : {}),
      },
      classId: null,
      mountId: switches ? null : mountAtRow(parent, afterRowId).mountId,
      mountLevel: switches ? DEFAULT_MOUNT_BOND_LEVEL : mountAtRow(parent, afterRowId).mountLevel,
      abilities: [...parent.abilities],
      equipment: [...(parent.equipment ?? [])],
      battalionId: parent.battalionId ?? null,
      weapon: parent.weapon,
      rows: [this.createRow()],
      comparators: [],
    };

    this.mutate((map) => ({ ...map, sections: [...map.sections, section] }));

    return section.id;
  }

  addBranch(parentId: number, afterRowId: number | null, draft: ExamDraft): number | null {
    const parent = this.mapState().sections.find((section) => section.id === parentId);

    if (!parent) {
      return null;
    }

    const reclass = draft.reclass === true;
    const passed = reclass || draft.passed;
    const keepClass = !reclass && draft.passed && draft.keepClass === true;
    const switches = passed && !keepClass;
    const section: SeedSection = {
      id: this.nextSectionId++,
      exam: {
        parentId,
        afterRowId,
        classId: draft.classId,
        chance: reclass ? 0 : draft.chance,
        passed,
        ...(reclass ? { reclass: true } : {}),
        ...(keepClass ? { keepClass: true } : {}),
      },
      classId: null,
      mountId: switches ? null : mountAtRow(parent, afterRowId).mountId,
      mountLevel: switches ? DEFAULT_MOUNT_BOND_LEVEL : mountAtRow(parent, afterRowId).mountLevel,
      abilities: [...parent.abilities],
      equipment: [...(parent.equipment ?? [])],
      battalionId: parent.battalionId ?? null,
      weapon: parent.weapon,
      rows: [this.createRow()],
      comparators: [],
    };

    this.mutate((map) => ({ ...map, sections: [...map.sections, section] }));

    return section.id;
  }

  forkClassChange(
    selectedId: number, parentId: number, afterRowId: number | null, draft: ExamDraft,
    beforeStart = false, predictCopiedRows = false,
  ): number | null {
    const map = this.mapState();
    const byId = new Map(map.sections.map((section) => [section.id, section]));
    const path: SeedSection[] = [];
    let current = byId.get(selectedId);
    while (current && current.id !== parentId) {
      path.unshift(current);
      current = current.exam ? byId.get(current.exam.parentId) : undefined;
    }
    if (!current) return null;

    const cut = afterRowId === null ? -1 : current.rows.findIndex((row) => row.id === afterRowId);
    if (afterRowId !== null && cut < 0) return null;
    const next = path[0];
    if (!beforeStart && next?.exam?.afterRowId === afterRowId) return null;
    const firstRow = current.rows[cut + 1];
    if (!beforeStart && (firstRow?.exam || firstRow?.reclassTo !== undefined)) return null;

    const cloneRows = (rows: readonly SeedRow[]) => rows.map((row) => ({
      ...row,
      id: this.nextRowId++,
      marks: { ...row.marks },
      ...(predictCopiedRows ? { predicted: true as const } : {}),
      ...(row.exam ? { exam: { ...row.exam } } : {}),
      ...(row.mount ? { mount: { ...row.mount } } : {}),
    }));
    const rows = cloneRows(current.rows.slice(cut + 1));
    if (!rows.length) rows.push(this.createRow());
    const rowIds = new Map(current.rows.slice(cut + 1).map((row, index) => [row.id, rows[index].id]));
    const reclass = draft.reclass === true;
    const passed = reclass || draft.passed;
    const keepClass = !reclass && passed && draft.keepClass === true;
    const switches = passed && !keepClass;
    const inheritedMount = mountAtRow(current, afterRowId);
    const first: SeedSection = {
      id: this.nextSectionId++,
      exam: {
        parentId, afterRowId, classId: draft.classId,
        chance: reclass ? 0 : draft.chance, passed,
        ...(reclass ? { reclass: true } : {}),
        ...(keepClass ? { keepClass: true } : {}),
      },
      classId: null,
      mountId: switches ? null : inheritedMount.mountId,
      mountLevel: switches ? DEFAULT_MOUNT_BOND_LEVEL : inheritedMount.mountLevel,
      abilities: [...current.abilities],
      equipment: [...(current.equipment ?? [])],
      battalionId: current.battalionId ?? null,
      weapon: current.weapon,
      rows,
      boosters: current.boosters?.flatMap((use) => {
        const rowId = use.rowId === null ? undefined : rowIds.get(use.rowId);
        return rowId === undefined ? [] : [{ rowId, counts: { ...use.counts } }];
      }),
      comparators: current.comparators.map((comparator) => ({
        ...comparator,
        id: this.nextComparatorId++,
        rows: rows.map((row, index) => ({
          id: row.id,
          marks: { ...(comparator.rows[cut + 1 + index]?.marks ?? ZERO_GROWTH) },
        })),
      })),
    };

    const added = [first];
    let previous = first;
    let previousIds = rowIds;
    for (const source of path) {
      const exam = source.exam!;
      const after = exam.afterRowId === null ? null : previousIds.get(exam.afterRowId);
      if (after === undefined) return null;
      const copiedRows = cloneRows(source.rows);
      const copiedIds = new Map(source.rows.map((row, index) => [row.id, copiedRows[index].id]));
      const copy: SeedSection = {
        ...source,
        id: this.nextSectionId++,
        exam: { ...exam, parentId: previous.id, afterRowId: after },
        abilities: [...source.abilities],
        equipment: [...(source.equipment ?? [])],
        rows: copiedRows,
        boosters: source.boosters?.map((use) => ({
          rowId: use.rowId === null ? null : copiedIds.get(use.rowId)!,
          counts: { ...use.counts },
        })),
        comparators: source.comparators.map((comparator) => ({
          ...comparator,
          id: this.nextComparatorId++,
          rows: comparator.rows.map((row) => ({ id: copiedIds.get(row.id)!, marks: { ...row.marks } })),
        })),
      };
      added.push(copy);
      previous = copy;
      previousIds = copiedIds;
    }
    this.mutate((value) => ({ ...value, sections: [...value.sections, ...added] }));
    return previous.id;
  }

  updateExam(sectionId: number, draft: ExamDraft): void {
    this.patch(sectionId, (section) =>
      section.exam
        ? {
            ...section,
            exam: {
              ...withoutKeepClass(section.exam),
              classId: draft.classId,
              chance: draft.chance,
              passed: draft.passed,
              ...(draft.passed && draft.keepClass ? { keepClass: true } : {}),
            },
            classId: switchesClass(draft) ? passedExamClass(section.classId, draft.classId) : null,
          }
        : section,
    );
  }

  canRemoveSection(sectionId: number): boolean {
    const sections = this.mapState().sections;

    return (
      sections.find((section) => section.id === sectionId)?.exam != null &&
      !sections.some((section) => section.exam?.parentId === sectionId)
    );
  }

  hasExamAfter(sectionId: number, rowId: number | null): boolean {
    return this.mapState().sections.some(
      (section) =>
        section.exam?.parentId === sectionId && section.exam.afterRowId === rowId,
    );
  }

  isBranchRow(sectionId: number, rowId: number): boolean {
    const rows = this.mapState().sections.find((section) => section.id === sectionId)?.rows ?? [];
    const index = rows.findIndex((row) => row.id === rowId);
    const before = index <= 0 ? null : rows[index - 1].id;

    return this.hasExamAfter(sectionId, rowId) || this.hasExamAfter(sectionId, before);
  }

  removeSection(sectionId: number): void {
    if (!this.canRemoveSection(sectionId)) {
      return;
    }

    this.mutate((map) => ({
      ...map,
      sections: map.sections.filter((section) => section.id !== sectionId),
    }));
  }

  private mutate(change: (map: SeedMap) => SeedMap): void {
    this.mapState.update((map) =>
      fillDefaultClass(
        clearUnavailableClasses(resetChangedClasses(map, change(map)), this.alwaysAvailable),
        this.alwaysAvailable,
      ),
    );
    this.changes.update((count) => count + 1);
  }

  private includeUsedClasses(map: SeedMap): SeedMap {
    const extra = new Set(map.availableClassIds);

    for (const section of map.sections) {
      const available = availableClassIds(map, section, this.alwaysAvailable);
      const used = [
        section.classId,
        ...section.comparators.map((comparator) => comparator.classId),
      ];

      for (const classId of used) {
        if (classId !== null && !available.has(classId)) {
          extra.add(classId);
        }
      }
    }

    return extra.size === map.availableClassIds.length
      ? map
      : { ...map, availableClassIds: [...extra] };
  }

  private patch(sectionId: number, change: (section: SeedSection) => SeedSection): void {
    this.mutate((map) => ({
      ...map,
      sections: map.sections.map((section) =>
        section.id === sectionId ? change(section) : section,
      ),
    }));
  }

  private patchComparator(
    sectionId: number,
    comparatorId: number,
    change: (comparator: SeedComparator) => SeedComparator,
  ): void {
    this.patch(sectionId, (section) => ({
      ...section,
      comparators: section.comparators.map((comparator) =>
        comparator.id === comparatorId ? change(comparator) : comparator,
      ),
    }));
  }

  private createMap(): SeedMap {
    return fillDefaultClass(
      {
        unitId: null,
        statsLevel: MIN_LEVEL,
        startStats: { ...EMPTY_STATS },
        seedFound: '',
        seedPopulated: false,
        availableClassIds: [],
        sections: [
          {
            id: this.nextSectionId++,
            exam: null,
            classId: null,
            mountId: null,
            mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
            abilities: [],
            equipment: [],
            weapon: null,
            rows: [this.createRow()],
            comparators: [],
          },
        ],
      },
      this.alwaysAvailable,
    );
  }

  private createRow(): SeedRow {
    return { id: this.nextRowId++, marks: { ...ZERO_GROWTH } };
  }
}

function resetChangedClasses(before: SeedMap, after: SeedMap): SeedMap {
  let changed = false;

  const sections = after.sections.map((section) => {
    const previous = before.sections.find((candidate) => candidate.id === section.id);
    const classId = effectiveClassId(after.sections, section);

    if (!previous || effectiveClassId(before.sections, previous) === classId) {
      return section;
    }

    changed = true;

    return {
      ...section,
      mountId: null,
      mountLevel: DEFAULT_MOUNT_BOND_LEVEL,
      comparators: section.comparators.map((comparator) =>
        comparator.classId === classId
          ? { ...comparator, classId: null, mountId: null, mountLevel: DEFAULT_MOUNT_BOND_LEVEL }
          : comparator,
      ),
    };
  });

  return changed ? { ...after, sections } : after;
}

function fillDefaultClass(map: SeedMap, always: readonly number[]): SeedMap {
  const base = map.sections.find((section) => !section.exam);
  const fallback = always[0];

  if (!base || base.classId !== null || fallback === undefined) {
    return map;
  }

  return {
    ...map,
    sections: map.sections.map((section) =>
      section === base ? { ...section, classId: fallback } : section,
    ),
  };
}

function clearUnavailableClasses(map: SeedMap, always: readonly number[]): SeedMap {
  let changed = false;

  const sections = map.sections.map((section) => {
    const available = availableClassIds(map, section, always);
    const keep = (classId: number | null) => classId === null || available.has(classId);
    const baseClassValid = keep(section.classId);
    const comparatorsValid = section.comparators.every((comparator) => keep(comparator.classId));
    const reclassesValid = section.rows.every((row) => keep(row.reclassTo ?? null));

    if (baseClassValid && comparatorsValid && reclassesValid) {
      return section;
    }

    changed = true;

    return {
      ...section,
      classId: baseClassValid ? section.classId : null,
      mountId: baseClassValid ? section.mountId : null,
      mountLevel: baseClassValid ? section.mountLevel : DEFAULT_MOUNT_BOND_LEVEL,
      rows: section.rows.map((row) => (keep(row.reclassTo ?? null) ? row : withReclass(row, null))),
      comparators: section.comparators.map((comparator) =>
        keep(comparator.classId)
          ? comparator
          : { ...comparator, classId: null, mountId: null, mountLevel: DEFAULT_MOUNT_BOND_LEVEL },
      ),
    };
  });

  return changed ? { ...map, sections } : map;
}

function passedExamClass(chosen: number | null, examClassId: number | null): number | null {
  return chosen === examClassId ? null : chosen;
}

function withoutKeepClass<T extends { keepClass?: boolean }>(exam: T): T {
  const { keepClass: _, ...rest } = exam;

  return rest as T;
}

function withReclass(row: SeedRow, classId: number | null): SeedRow {
  const { reclassTo: _, ...rest } = row;

  return classId === null ? rest : { ...rest, reclassTo: classId };
}

function withExam(row: SeedRow, exam: InlineExam | null): SeedRow {
  const { exam: _, ...rest } = row;

  if (exam === null) {
    const { seedSearchIgnoredExam: __, ...withoutIgnoredExam } = rest;
    return withoutIgnoredExam;
  }
  return { ...rest, exam: { ...exam } };
}

function foldEndExams(sections: SeedSection[]): SeedSection[] {
  let result = sections;
  let folded = true;

  while (folded) {
    folded = false;

    for (const section of result) {
      const exam = section.exam;
      const parent = exam && result.find((candidate) => candidate.id === exam.parentId);
      const siblings = exam
        ? result.filter(
            (candidate) =>
              candidate.exam?.parentId === exam.parentId && candidate.exam.afterRowId === exam.afterRowId,
          ).length
        : 0;

      if (!exam || !parent || exam.reclass || siblings > 1 || !canFold(section, parent, exam)) {
        continue;
      }

      const [first, ...rest] = section.rows;
      const parentMount = mountAtRow(parent, exam.afterRowId);
      const firstRow = first.mount || (section.mountId === parentMount.mountId && section.mountLevel === parentMount.mountLevel)
        ? first
        : { ...first, mount: { mountId: section.mountId, mountLevel: section.mountLevel } };
      const merged: SeedSection = {
        ...parent,
        rows: [
          ...parent.rows,
          withExam(withReclass(section.seedSearchIgnoredBranchExam
            ? { ...firstRow, seedSearchIgnoredExam: true } : firstRow, null), {
            classId: exam.classId,
            chance: exam.chance,
            passed: exam.passed,
            ...(exam.keepClass ? { keepClass: true } : {}),
          }),
          ...rest,
        ],
        comparators: [],
      };

      result = result
        .filter((candidate) => candidate.id !== section.id)
        .map((candidate) => {
          if (candidate.id === parent.id) {
            return merged;
          }

          return candidate.exam?.parentId === section.id
            ? { ...candidate, exam: { ...candidate.exam, parentId: parent.id } }
            : candidate;
        });
      folded = true;
      break;
    }
  }

  return result;
}

function canFold(section: SeedSection, parent: SeedSection, exam: SeedExam): boolean {
  const atEnd = parent.rows.length > 0 && exam.afterRowId === parent.rows.at(-1)!.id;
  const switches = switchesClass(exam);
  const parentMount = mountAtRow(parent, exam.afterRowId);
  const sameMount = switches
    ? section.mountId === null || (section.mountId === parentMount.mountId && section.mountLevel === parentMount.mountLevel)
    : section.mountId === parentMount.mountId && section.mountLevel === parentMount.mountLevel;
  const sameClass = !switches || section.classId === null || section.classId === exam.classId;
  const first = section.rows[0];

  return (
    !section.boosters?.length &&
    atEnd &&
    sameMount &&
    sameClass &&
    first !== undefined &&
    first.reclassTo === undefined &&
    section.comparators.length === 0 &&
    parent.comparators.length === 0 &&
    section.weapon === parent.weapon &&
    (section.battalionId ?? null) === (parent.battalionId ?? null) &&
    section.abilities.join('\n') === parent.abilities.join('\n')
  );
}

function toggle(rows: SeedRow[], rowId: number, stat: StatKey): SeedRow[] {
  return rows.map((row) =>
    row.id === rowId
      ? { ...recordedRow(row), marks: { ...row.marks, [stat]: row.marks[stat] > 0 ? 0 : 1 } }
      : row,
  );
}

function recordedRow(row: SeedRow): SeedRow {
  if (!row.predicted) return row;
  const { predicted: _, ...rest } = row;
  return rest;
}
