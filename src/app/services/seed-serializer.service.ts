import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

import { Battalion, Mount, Unit, UnitClass } from '../models/growth.models';
import { copyDeterministicSettings, copyLoadout, SeedMapDto, SeedMapSnapshot } from '../models/seed-save';
import { GrowthDataService } from './growth-data.service';
import { ITEMS } from '../models/equipment';
import { formatSeed } from '../models/deterministic-growth';

@Injectable({ providedIn: 'root' })
export class SeedSerializerService {
  private readonly api = inject(GrowthDataService);
  private readonly battalions = toSignal(this.api.getBattalions(), { initialValue: [] as Battalion[] });

  private readonly units = toSignal(this.api.getUnits(), {
    initialValue: [] as Unit[],
  });
  private readonly classes = toSignal(this.api.getClasses(), {
    initialValue: [] as UnitClass[],
  });
  private readonly mounts = toSignal(this.api.getMounts(), {
    initialValue: [] as Mount[],
  });

  toDto(snapshot: SeedMapSnapshot): SeedMapDto {
    return {
      unit: this.nameOf(this.units(), snapshot.unitId),
      statsLevel: snapshot.statsLevel,
      startStats: { ...snapshot.startStats },
      ...(snapshot.skillRanks ? { skillRanks: { ...snapshot.skillRanks } } : {}),
      ...(snapshot.rng ? { rng: copyDeterministicSettings(snapshot.rng) } : {}),
      seedFound: snapshot.seedFound ?? (snapshot.rng?.seed == null ? '' : formatSeed(snapshot.rng.seed)),
      seedPopulated: snapshot.seedPopulated ?? (snapshot.rng?.seed != null),
      ...(snapshot.loadout ? { loadout: copyLoadout(snapshot.loadout) } : {}),
      availableClasses: snapshot.availableClassIds.flatMap((id) => {
        const name = this.nameOf(this.classes(), id);
        return name === null ? [] : [name];
      }),
      sections: snapshot.sections.map((section) => ({
        exam: section.exam && {
          parent: section.exam.parentIndex,
          afterRow: section.exam.afterRowIndex,
          unitClass: this.nameOf(this.classes(), section.exam.classId),
          chance: section.exam.chance,
          passed: section.exam.passed,
          ...(section.exam.reclass ? { reclass: true } : {}),
          ...(section.exam.keepClass ? { keepClass: true } : {}),
        },
        unitClass: this.nameOf(this.classes(), section.classId),
        mount: this.nameOf(this.mounts(), section.mountId),
        mountLevel: section.mountLevel,
        abilities: [...section.abilities],
        equipment: [...(section.equipment ?? [])],
        ...(section.battalionId != null ? { battalion: this.nameOf(this.battalions(), section.battalionId) } : {}),
        weapon: section.weapon,
        rows: section.rows,
        ...(section.boosters?.length ? { boosters: section.boosters.map((use) => ({ ...use, counts: { ...use.counts } })) } : {}),
        ...(section.mountChanges?.length ? {
          mountChanges: section.mountChanges.map((change) => ({
            row: change.rowIndex,
            mount: this.nameOf(this.mounts(), change.mountId),
            mountLevel: change.mountLevel,
          })),
        } : {}),
        reclasses: section.reclasses.flatMap((reclass) => {
          const unitClass = this.nameOf(this.classes(), reclass.classId);
          return unitClass === null ? [] : [{ row: reclass.rowIndex, unitClass }];
        }),
        exams: section.exams.map((exam) => ({
          row: exam.rowIndex,
          unitClass: this.nameOf(this.classes(), exam.classId),
          chance: exam.chance,
          passed: exam.passed,
          ...(exam.keepClass ? { keepClass: true } : {}),
        })),
        ...(section.predictedRows?.length ? { predictedRows: [...section.predictedRows] } : {}),
        ...(section.seedSearchSelectedRows?.length ? { seedSearchSelectedRows: [...section.seedSearchSelectedRows] } : {}),
        ...(section.seedSearchIgnoredRows?.length ? { seedSearchIgnoredRows: [...section.seedSearchIgnoredRows] } : {}),
        ...(section.seedSearchIgnoredExams?.length ? { seedSearchIgnoredExams: [...section.seedSearchIgnoredExams] } : {}),
        ...(section.seedSearchIgnoredBranchExam ? { seedSearchIgnoredBranchExam: true as const } : {}),
        comparators: section.comparators.map((comparator) => ({
          unitClass: this.nameOf(this.classes(), comparator.classId),
          mount: this.nameOf(this.mounts(), comparator.mountId),
          mountLevel: comparator.mountLevel,
          rows: comparator.rows,
        })),
      })),
    };
  }

  fromDto(seed: SeedMapDto): SeedMapSnapshot {
    return {
      unitId: this.idOf(this.units(), seed.unit),
      statsLevel: seed.statsLevel,
      startStats: { ...seed.startStats },
      ...(seed.skillRanks ? { skillRanks: { ...seed.skillRanks } } : {}),
      ...(seed.rng ? { rng: copyDeterministicSettings(seed.rng) } : {}),
      ...(seed.seedFound === undefined ? {} : { seedFound: seed.seedFound }),
      ...(seed.seedPopulated === undefined ? {} : { seedPopulated: seed.seedPopulated }),
      ...(seed.loadout ? { loadout: copyLoadout(seed.loadout) } : {}),
      availableClassIds: seed.availableClasses.flatMap((name) => {
        const id = this.idOf(this.classes(), name);
        return id === null ? [] : [id];
      }),
      sections: seed.sections.map((section) => ({
        exam: section.exam && {
          parentIndex: section.exam.parent,
          afterRowIndex: section.exam.afterRow,
          classId: this.idOf(this.classes(), section.exam.unitClass),
          chance: section.exam.chance,
          passed: section.exam.passed,
          ...(section.exam.reclass ? { reclass: true } : {}),
          ...(section.exam.keepClass ? { keepClass: true } : {}),
        },
        classId: this.idOf(this.classes(), section.unitClass),
        mountId: this.idOf(this.mounts(), section.mount),
        mountLevel: section.mountLevel,
        abilities: [...section.abilities],
        equipment: [...(section.equipment ?? [])],
        ...(section.battalion ? { battalionId: this.idOf(this.battalions(), section.battalion) } : {}),
        weapon: section.weapon,
        rows: section.rows,
        ...(section.boosters?.length ? { boosters: section.boosters.map((use) => ({ ...use, counts: { ...use.counts } })) } : {}),
        ...(section.mountChanges?.length ? {
          mountChanges: section.mountChanges.map((change) => ({
            rowIndex: change.row,
            mountId: this.idOf(this.mounts(), change.mount),
            mountLevel: change.mountLevel,
          })),
        } : {}),
        reclasses: section.reclasses.flatMap((reclass) => {
          const classId = this.idOf(this.classes(), reclass.unitClass);
          return classId === null ? [] : [{ rowIndex: reclass.row, classId }];
        }),
        exams: section.exams.map((exam) => ({
          rowIndex: exam.row,
          classId: this.idOf(this.classes(), exam.unitClass),
          chance: exam.chance,
          passed: exam.passed,
          ...(exam.keepClass ? { keepClass: true } : {}),
        })),
        ...(section.predictedRows?.length ? { predictedRows: [...section.predictedRows] } : {}),
        ...(section.seedSearchSelectedRows?.length ? { seedSearchSelectedRows: [...section.seedSearchSelectedRows] } : {}),
        ...(section.seedSearchIgnoredRows?.length ? { seedSearchIgnoredRows: [...section.seedSearchIgnoredRows] } : {}),
        ...(section.seedSearchIgnoredExams?.length ? { seedSearchIgnoredExams: [...section.seedSearchIgnoredExams] } : {}),
        ...(section.seedSearchIgnoredBranchExam ? { seedSearchIgnoredBranchExam: true as const } : {}),
        comparators: section.comparators.map((comparator) => ({
          classId: this.idOf(this.classes(), comparator.unitClass),
          mountId: this.idOf(this.mounts(), comparator.mount),
          mountLevel: comparator.mountLevel,
          rows: comparator.rows,
        })),
      })),
    };
  }

  missingNames(seed: SeedMapDto): string[] {
    const missing = new Set<string>();

    const check = (
      list: readonly { id: number; name: string }[],
      name: string | null,
    ) => {
      if (name !== null && this.idOf(list, name) === null) {
        missing.add(name);
      }
    };

    check(this.units(), seed.unit);
    for (const name of [...(seed.loadout?.equipment ?? []), ...(seed.loadout?.inventory ?? []), ...(seed.loadout?.spells ?? [])]) {
      if (!ITEMS.some((item) => item.Name === name)) missing.add(name);
    }

    for (const name of seed.availableClasses) {
      check(this.classes(), name);
    }

    for (const section of seed.sections) {
      check(this.classes(), section.unitClass);
      check(this.mounts(), section.mount);
      check(this.battalions(), section.battalion ?? null);
      for (const change of section.mountChanges ?? []) {
        check(this.mounts(), change.mount);
      }
      for (const name of section.equipment ?? []) {
        if (!ITEMS.some((item) => item.Name === name)) {
          missing.add(name);
        }
      }

      if (section.exam) {
        check(this.classes(), section.exam.unitClass);
      }

      for (const comparator of section.comparators) {
        check(this.classes(), comparator.unitClass);
        check(this.mounts(), comparator.mount);
      }
    }

    return [...missing];
  }

  private nameOf(
    list: readonly { id: number; name: string }[],
    id: number | null,
  ): string | null {
    return id === null ? null : (list.find((e) => e.id === id)?.name ?? null);
  }

  private idOf(
    list: readonly { id: number; name: string }[],
    name: string | null,
  ): number | null {
    return name === null ? null : (list.find((e) => e.name === name)?.id ?? null);
  }
}
