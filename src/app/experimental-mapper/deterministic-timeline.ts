import { computed } from '@angular/core';
import {
  advanceSeed, DeterministicExamResult, DeterministicGrowthResult, EXPERIMENTAL_RULES, PART_MINIMUMS, RNG_STAT_ORDER,
  simulateExam, simulateLevelUp,
} from '../models/deterministic-growth';
import { GrowthRates, STAT_KEYS, StatKey, toGrowth } from '../models/growth.models';
import { DeterministicSettings } from '../models/seed-save';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { MAX_LEVEL, PredictedRowsPlan } from '../services/seed-mapper-state.service';

export interface RowPrediction {
  slot: number;
  level: number;
  result: DeterministicGrowthResult;
  recorded: boolean;
  predicted: boolean;
  observed: Record<StatKey, boolean>;
  conflicts: StatKey[];
}

export interface ExamPrediction {
  slot: number;
  chance: number;
  recordedPassed: boolean;
  result: DeterministicExamResult;
  conflict: boolean;
}

export interface TimelineEvent {
  slot: number;
  kind: 'level' | 'exam';
  label: string;
  view: SectionView;
  rowIndex: number;
  level: number;
}

export const DEFAULT_SETTINGS: DeterministicSettings = { seed: null, slot: 0, part3Level: null, source: 'manual' };

export class DeterministicTimeline {
  constructor(private readonly mapper: SeedMapperPageComponent) {}

  readonly settings = computed<DeterministicSettings>(() => this.mapper.seedMap().rng ?? DEFAULT_SETTINGS);

  private readonly seeds = computed(() => {
    const { seed, slot } = this.settings();
    return { slot, values: seed === null ? [] : [seed >>> 0] };
  });

  seedAt(slot: number): number | null {
    const seeds = this.seeds();
    const offset = slot - seeds.slot;
    if (seeds.values.length === 0 || offset < 0) return null;
    while (seeds.values.length <= offset) seeds.values.push(advanceSeed(seeds.values[seeds.values.length - 1]));
    return seeds.values[offset];
  }

  minimumAt(level: number): number {
    const settings = this.settings();
    return settings.part3Level !== null && level >= settings.part3Level
      ? PART_MINIMUMS[3]
      : PART_MINIMUMS[1];
  }

  roomAt(view: SectionView, rowIndex: number): GrowthRates {
    return toGrowth(Object.fromEntries(STAT_KEYS.map((stat) => [stat, this.mapper.statRoomAt(view, rowIndex, stat)])));
  }

  observedAt(view: SectionView, rowIndex: number): { recorded: boolean; predicted: boolean; observed: Record<StatKey, boolean> } {
    const owner = this.mapper.rowOwner(view, rowIndex);
    const row = owner.view.section.rows[owner.rowIndex] ?? view.section.rows[rowIndex];
    const growth = this.mapper.rowGrowth(view, rowIndex);
    const observed = {} as Record<StatKey, boolean>;
    for (const stat of STAT_KEYS) {
      observed[stat] = row.marks[stat] > 0 || ((growth?.[stat] ?? 0) >= 100 && this.mapper.statRoomAt(view, rowIndex, stat) > 0);
    }
    const predicted = row.predicted === true;
    return { recorded: !predicted && STAT_KEYS.some((stat) => row.marks[stat] > 0), predicted, observed };
  }

  rowPrediction(view: SectionView, rowIndex: number): RowPrediction | null {
    const slot = this.mapper.slotOf(view, rowIndex);
    const seed = this.seedAt(slot);
    const growth = this.mapper.rowGrowth(view, rowIndex);
    if (seed === null || !growth) return null;
    const level = this.mapper.levelOf(view, rowIndex);
    const result = simulateLevelUp(seed, growth, this.roomAt(view, rowIndex), this.minimumAt(level), EXPERIMENTAL_RULES);
    const { recorded, predicted, observed } = this.observedAt(view, rowIndex);
    const conflicts = recorded ? RNG_STAT_ORDER.filter((stat) => (result.finalGains[stat] > 0) !== observed[stat]) : [];
    return { slot, level, result, recorded, predicted, observed, conflicts };
  }

  inlineExamPrediction(view: SectionView, rowIndex: number): ExamPrediction | null {
    const exam = view.section.rows[rowIndex]?.exam;
    return exam ? this.examPrediction(this.mapper.slotOf(view, rowIndex) - 1, exam.chance, exam.passed) : null;
  }

  branchExamPrediction(view: SectionView): ExamPrediction | null {
    const exam = view.section.exam;
    return exam && view.exam && !exam.reclass ? this.examPrediction(view.exam.slot, exam.chance, exam.passed) : null;
  }

  examPrediction(slot: number, chance: number, recordedPassed: boolean): ExamPrediction | null {
    const seed = this.seedAt(slot);
    if (seed === null) return null;
    const result = simulateExam(seed, chance);
    return { slot, chance, recordedPassed, result, conflict: result.passed !== recordedPassed };
  }

  private slotAfter(view: SectionView, count: number): number {
    return count === 0 ? view.firstSlot : this.mapper.slotOf(view, count - 1) + 1;
  }

  chainOf(view: SectionView): { view: SectionView; lastIndex: number }[] {
    const views = this.mapper.sectionViews();
    const chain: SectionView[] = [view];
    for (let current = view; current.section.exam;) {
      const parent = views.find((candidate) => candidate.section.id === current.section.exam!.parentId);
      if (!parent) break;
      chain.unshift(parent);
      current = parent;
    }
    return chain.map((link, index) => {
      const next = chain[index + 1];
      const cut = next?.section.exam?.afterRowId;
      const rows = link.section.rows;
      return { view: link, lastIndex: next ? (cut == null ? -1 : rows.findIndex((row) => row.id === cut)) : rows.length - 1 };
    });
  }

  eventsOf(view: SectionView): TimelineEvent[] {
    const events: TimelineEvent[] = [];
    const chain = this.chainOf(view);
    chain.forEach(({ view: link, lastIndex }, index) => {
      for (let rowIndex = 0; rowIndex <= lastIndex; rowIndex++) {
        const slot = this.mapper.slotOf(link, rowIndex);
        const level = this.mapper.levelOf(link, rowIndex);
        const exam = link.section.rows[rowIndex].exam;
        if (exam) {
          events.push({ slot: slot - 1, kind: 'exam', label: `${this.mapper.className(exam.classId)} exam (${exam.chance}%)`, view: link, rowIndex, level });
        }
        events.push({ slot, kind: 'level', label: `Lv ${level}`, view: link, rowIndex, level });
      }
      const next = chain[index + 1]?.view;
      if (next?.exam && next.section.exam && !next.section.exam.reclass) {
        events.push({
          slot: next.exam.slot, kind: 'exam', label: `${this.mapper.className(next.section.exam.classId)} exam (${next.section.exam.chance}%)`,
          view: next, rowIndex: -1, level: next.exam.level,
        });
      }
    });
    return events;
  }

  predictedRowPlans(): PredictedRowsPlan[] {
    const views = this.mapper.sectionViews();
    const seeded = this.settings().seed !== null;
    return views.flatMap((view) => {
      const plan = seeded ? this.predictionPlan(view) : this.removalPlan(view, views);
      return plan ? [plan] : [];
    });
  }

  private predictionPlan(view: SectionView): PredictedRowsPlan | null {
    const rows = view.section.rows;
    const end = this.mapper.endLevelOf(view);
    const delta = toGrowth(null);
    const marks: PredictedRowsPlan['marks'] = [];
    rows.forEach((row, rowIndex) => {
      const unrecorded = rowIndex === rows.length - 1 && end < MAX_LEVEL && !row.exam && STAT_KEYS.every((stat) => row.marks[stat] === 0);
      const growth = this.mapper.rowGrowth(view, rowIndex);
      const seed = this.seedAt(this.mapper.slotOf(view, rowIndex));
      if ((!row.predicted && !unrecorded) || !growth || seed === null) return;
      const room = this.roomAt(view, rowIndex);
      for (const stat of STAT_KEYS) room[stat] = Math.max(0, room[stat] - delta[stat]);
      const result = simulateLevelUp(seed, growth, room, this.minimumAt(this.mapper.levelOf(view, rowIndex)), EXPERIMENTAL_RULES);
      const next = predictedMarks(result, growth);
      if (!row.predicted || STAT_KEYS.some((stat) => next[stat] !== row.marks[stat])) {
        marks.push({ rowId: row.id, marks: next });
        for (const stat of STAT_KEYS) delta[stat] += markedGain(next, growth, stat) - markedGain(row.marks, growth, stat);
      }
    });
    const append: GrowthRates[] = [];
    const room = this.roomAt(view, rows.length);
    for (const stat of STAT_KEYS) room[stat] = Math.max(0, room[stat] - delta[stat]);
    for (let level = end + 1, slot = this.slotAfter(view, rows.length); level <= MAX_LEVEL; level++, slot++) {
      const seed = this.seedAt(slot);
      const growth = this.mapper.forecastGrowth(view, level);
      if (seed === null || !growth) break;
      const result = simulateLevelUp(seed, growth, room, this.minimumAt(level), EXPERIMENTAL_RULES);
      for (const stat of STAT_KEYS) room[stat] = Math.max(0, room[stat] - result.finalGains[stat]);
      append.push(predictedMarks(result, growth));
    }
    return marks.length || append.length ? { sectionId: view.section.id, marks, append, remove: [], clear: [] } : null;
  }

  private removalPlan(view: SectionView, views: readonly SectionView[]): PredictedRowsPlan | null {
    const rows = view.section.rows;
    const anchors = new Set(views.flatMap((other) => other.section.exam?.parentId === view.section.id ? [other.section.exam.afterRowId] : []));
    const remove: number[] = [];
    for (let index = rows.length - 1; index > 0; index--) {
      const row = rows[index];
      if (!row.predicted || anchors.has(row.id) || row.exam || row.reclassTo !== undefined || row.mount) break;
      remove.push(row.id);
    }
    const first = rows[0];
    const clear = remove.length === rows.length - 1 && first?.predicted && !anchors.has(first.id) && !first.exam && first.reclassTo === undefined && !first.mount
      ? [first.id] : [];
    return remove.length || clear.length ? { sectionId: view.section.id, marks: [], append: [], remove, clear } : null;
  }
}

export function predictedMarks(result: DeterministicGrowthResult, growth: GrowthRates): GrowthRates {
  return toGrowth(Object.fromEntries(STAT_KEYS.map((stat) => {
    const gain = result.finalGains[stat];
    return [stat, growth[stat] >= 100 && gain === 1 ? 0 : gain];
  })));
}

function markedGain(marks: GrowthRates, growth: GrowthRates, stat: StatKey): number {
  return marks[stat] > 0 ? marks[stat] : growth[stat] >= 100 ? 1 : 0;
}
