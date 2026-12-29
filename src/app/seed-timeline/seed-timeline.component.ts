import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, effect, ElementRef, HostListener, input, model, signal, untracked, viewChild } from '@angular/core';
import { GrowthRates, isEquippedMount, Mount, STAT_KEYS, STAT_LABELS, StatKey } from '../models/growth.models';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { MountDialogComponent } from '../mount-dialog/mount-dialog.component';
import { mountIconUrl } from '../icon-links';
import { boosterDescription } from '../models/stat-boosters';
import { StatIncreaseMenuComponent } from '../stat-increase-menu/stat-increase-menu.component';
import { CompactBreakdown, SHEET_BASIC_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS, compactBreakdown } from '../models/stat-display';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import type { ExamPrediction, RowPrediction } from '../experimental-mapper/deterministic-timeline';
import { rollPercent } from '../models/deterministic-growth';

interface TimelineLevel {
  kind: 'level';
  key: string;
  view: SectionView;
  rowIndex: number;
  level: number;
  className: string;
  marks: GrowthRates;
  auto: Record<StatKey, boolean>;
  editable: boolean;
  source: string | null;
  note: string | null;
  mount: Mount | null;
  bondLevel: number | null;
  mountEditable: boolean;
  /** Experimental view only: the deterministic prediction for this level-up and any exam taken before it. */
  prediction: RowPrediction | null;
  examPrediction: ExamPrediction | null;
  /** Experimental view: the marks were filled from the seed. */
  predicted: boolean;
  /** Experimental view: a known level-up raised at most two stats. */
  rerollCandidate: boolean;
  hasFloorSuggestion: boolean;
}

interface ForkOption {
  sectionId: number;
  label: string;
  active: boolean;
}

interface TimelineFork {
  kind: 'fork';
  key: string;
  level: number;
  options: ForkOption[];
}

interface TimelineBranch {
  kind: 'branch';
  key: string;
  label: string;
  detail: string;
  examPrediction: ExamPrediction | null;
}

interface TimelineGrowth {
  kind: 'growth';
  key: string;
  className: string;
  growth: GrowthRates;
  details: Record<StatKey, { boosted: boolean; title: string; breakdown: CompactBreakdown }>;
}

type TimelineItem = TimelineLevel | TimelineFork | TimelineBranch | TimelineGrowth;

interface TimelineOption {
  id: number;
  label: string;
}

@Component({
  selector: 'app-seed-timeline',
  imports: [MountDialogComponent, NgTemplateOutlet, StatIncreaseMenuComponent, StatTooltipComponent],
  templateUrl: './seed-timeline.component.html',
  styleUrls: ['../styles/stat-popover.scss', './seed-timeline.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--timeline-bar-height]': 'barHeight() + "px"' },
})
export class SeedTimelineComponent {
  readonly mapper = input.required<SeedMapperPageComponent>();
  readonly mountEditorKey = signal<string | null>(null);
  readonly timelineBar = viewChild<ElementRef<HTMLElement>>('timelineBar');
  readonly barHeight = signal(0);
  readonly actionMenu = viewChild<ElementRef<HTMLElement>>('actionMenu');
  readonly actionsTrigger = viewChild<ElementRef<HTMLButtonElement>>('actionsTrigger');
  readonly actionsOpen = signal(false);
  readonly actionsAbove = signal(false);
  readonly actionsMaxHeight = signal(0);

  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;
  readonly basicDescriptions = SHEET_BASIC_DESCRIPTIONS;
  readonly growthDescriptions = SHEET_GROWTH_DESCRIPTIONS;
  readonly compactBreakdown = compactBreakdown;

  readonly focusId = model<number | null>(null);

  private readonly views = computed(() => this.mapper().sectionViews());

  readonly focused = computed<SectionView | null>(
    () => this.views().find((view) => view.section.id === this.focusId()) ?? this.views().at(-1) ?? null,
  );

  readonly expandedStatRows = computed(() => {
    const focus = this.focused();
    if (!focus) return [];
    const totals = this.mapper().endStatsOf(focus);
    return [
      { key: 'base', label: 'Base', values: totals.map((total) => total.baseValue === null ? null : total.baseValue - total.gained) },
      { key: 'class', label: 'Class', values: totals.map((total) => total.appliedClassBonus) },
      { key: 'bonus', label: 'Bonus', values: totals.map((total) => total.appliedNonClassBonus) },
      { key: 'level', label: 'Level', values: totals.map((total) => total.gained) },
      { key: 'current', label: 'Current', values: totals.map((total) => total.value) },
    ];
  });

  /** The full stat breakdown shows while the sheet is expanded, or once the mobile summary's table scrolls away. */
  readonly statRowsOpen = computed(() => this.mapper().sheetExpanded() || this.mapper().summaryTableHidden());

  readonly mountEditor = computed<TimelineLevel | null>(() => {
    const key = this.mountEditorKey();
    const item = key ? this.items().find((candidate) => candidate.key === key) : null;
    return item?.kind === 'level' ? item : null;
  });

  constructor() {
    afterRenderEffect((onCleanup) => {
      if (!this.actionsOpen()) return;
      this.updateActionsPlacement();
      const menu = this.actionMenu()?.nativeElement;
      const scrollers = [menu?.closest('main'), menu?.closest('.seeds')];
      const close = () => this.closeActions();
      scrollers.forEach((scroller) => scroller?.addEventListener('scroll', close, { passive: true }));
      onCleanup(() => scrollers.forEach((scroller) => scroller?.removeEventListener('scroll', close)));
    });
    afterRenderEffect((onCleanup) => {
      const bar = this.timelineBar()?.nativeElement;
      if (!bar) return;
      const observer = new ResizeObserver(() => this.barHeight.set(bar.getBoundingClientRect().height));
      observer.observe(bar);
      this.barHeight.set(bar.getBoundingClientRect().height);
      onCleanup(() => observer.disconnect());
    });
    effect(() => {
      this.mapper().timelineResetVersion();
      untracked(() => this.focusId.set(null));
    });

    effect(() => {
      const created = this.mapper().createdBranchId();

      if (created !== null) {
        untracked(() => {
          if (this.focusId() !== null) {
            this.focusId.set(created);
          }
          this.mapper().createdBranchId.set(null);
        });
      }
    });
  }

  toggleActions(): void {
    if (this.actionsOpen()) {
      this.closeActions();
      return;
    }
    this.updateActionsPlacement();
    this.actionsOpen.set(true);
  }

  private updateActionsPlacement(): void {
    const trigger = this.actionsTrigger()?.nativeElement;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = trigger.closest('main')?.getBoundingClientRect();
    const below = Math.max(0, Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight) - rect.bottom - 8);
    const above = Math.max(0, rect.top - Math.max(0, viewport?.top ?? 0) - 8);
    const opensAbove = below < 240 && above > below;
    this.actionsAbove.set(opensAbove);
    this.actionsMaxHeight.set(opensAbove ? above : below);
  }

  onActionClick(event: MouseEvent): void {
    if (this.actionsOpen() && event.target instanceof Element && event.target.closest('button:not(:disabled)')) {
      this.closeActions(true);
    }
  }

  onActionsEscape(event: Event): void {
    if (!this.actionsOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeActions(true);
  }

  @HostListener('document:click', ['$event'])
  onOutsideActionsClick(event: MouseEvent): void {
    if (event.target instanceof Node && !this.actionMenu()?.nativeElement.contains(event.target)) {
      this.closeActions();
    }
  }

  @HostListener('window:resize')
  closeActions(returnFocus = false): void {
    this.actionsOpen.set(false);
    if (returnFocus) this.actionsTrigger()?.nativeElement.focus();
  }

  private chainOf(view: SectionView): SectionView[] {
    const byId = new Map(this.views().map((candidate) => [candidate.section.id, candidate]));
    const chain: SectionView[] = [];
    let current: SectionView | undefined = view;

    while (current) {
      chain.unshift(current);
      const parentId: number | undefined = current.section.exam?.parentId;
      current = parentId === undefined ? undefined : byId.get(parentId);
    }

    return chain;
  }

  private branchLabel(view: SectionView): string {
    const exam = view.section.exam;
    const name = this.mapper().className(view.classId);

    if (!exam) {
      return view.title;
    }

    if (exam.reclass) {
      return `↻ ${name}`;
    }

    return `${this.mapper().className(exam.classId)} ${exam.passed ? '✓' : '✗'}${exam.keepClass ? ` (stay ${name})` : ''}`;
  }

  readonly timelines = computed<TimelineOption[]>(() =>
    this.views().map((view) => ({
      id: view.section.id,
      label: view.section.exam ? `→ ${this.branchLabel(view)} Lv ${this.mapper().startLevelOf(view)}` : 'Seed',
    })),
  );

  private childrenAt(view: SectionView, afterRowId: number | null): SectionView[] {
    return this.views().filter(
      (candidate) =>
        candidate.section.exam?.parentId === view.section.id && candidate.section.exam.afterRowId === afterRowId,
    );
  }

  private fork(view: SectionView, afterRowId: number | null, level: number, activeId: number): TimelineFork {
    return {
      kind: 'fork',
      key: `fork-${view.section.id}-${afterRowId ?? 'start'}`,
      level,
      options: [
        { sectionId: view.section.id, label: 'No branch', active: activeId === view.section.id },
        ...this.childrenAt(view, afterRowId).map((child) => ({
          sectionId: child.section.id,
          label: this.branchLabel(child),
          active: activeId === child.section.id,
        })),
      ],
    };
  }

  private levelItem(view: SectionView, rowIndex: number, focused: SectionView): TimelineLevel {
    const mapper = this.mapper();
    const row = view.section.rows[rowIndex];
    const owner = mapper.rowOwner(view, rowIndex);
    const ownRow = owner.view.section.id === view.section.id && owner.rowIndex === rowIndex;
    const ownerRow = owner.view.section.rows[owner.rowIndex] ?? row;
    const cells = mapper.effectiveRow(mapper.rowGrowth(view, rowIndex), ownerRow, mapper.slotOf(view, rowIndex));
    const inherited = view.section.id !== focused.section.id;
    let source: string | null = null;

    if (!ownRow) {
      source = `Same roll and growth rates as ${owner.view.title} Lv ${mapper.levelOf(owner.view, owner.rowIndex)}`;
    } else if (inherited) {
      source = `Shared with ${view.title}; focus it to edit`;
    }

    let note: string | null = null;

    if (row.exam) {
      note = `${row.exam.passed ? 'Exam' : 'Skip'} at Lv ${mapper.levelOf(view, rowIndex) - 1}: ${mapper.className(row.exam.classId)}`;
    } else if (row.reclassTo !== undefined) {
      note = `Reclass: ${mapper.className(row.reclassTo)}`;
    }
    const boosters = boosterDescription(view.section.boosters?.find((use) => use.rowId === row.id)?.counts ?? {});
    if (boosters) note = [note, boosters].filter(Boolean).join(' · ');

    const { mount, level: bondLevel } = mapper.rowMount(view, rowIndex);
    const prediction = mapper.experimental ? mapper.deterministic.rowPrediction(view, rowIndex) : null;
    const examPrediction = mapper.experimental ? mapper.deterministic.inlineExamPrediction(view, rowIndex) : null;

    for (const stat of this.statKeys) {
      const room = mapper.statRoomAt(view, rowIndex, stat);
      if (cells.marks[stat] > room) cells.marks[stat] = room;
      if (room === 0) cells.auto[stat] = false;
    }
    const recorded = !ownerRow.predicted && this.statKeys.some((stat) => ownerRow.marks[stat] > 0);
    const gains = prediction && !recorded
      ? this.statKeys.filter((stat) => prediction.result.finalGains[stat] > 0).length
      : this.statKeys.filter((stat) => cells.marks[stat] > 0).length;

    return {
      kind: 'level',
      key: `level-${view.section.id}-${row.id}`,
      view,
      rowIndex,
      level: mapper.levelOf(view, rowIndex),
      className: mapper.className(mapper.rowClassId(view, rowIndex)),
      marks: cells.marks,
      auto: cells.auto,
      editable: ownRow && !inherited,
      source,
      note,
      mount,
      bondLevel,
      mountEditable: !inherited,
      prediction,
      examPrediction,
      predicted: prediction?.predicted ?? false,
      rerollCandidate: mapper.experimental && (recorded || prediction !== null) && gains <= 2,
      hasFloorSuggestion: mapper.floorSuggestionsAt(view, rowIndex).length > 0,
    };
  }

  readonly items = computed<TimelineItem[]>(() => {
    const focused = this.focused();

    if (!focused) {
      return [];
    }

    const mapper = this.mapper();
    const chain = this.chainOf(focused);
    const items: TimelineItem[] = [];
    let shownGrowth: string | null = null;

    const pushLevel = (view: SectionView, rowIndex: number) => {
      const growth = mapper.rowGrowth(view, rowIndex);
      const details = mapper.rowGrowthDetails(view, rowIndex);
      const growthKey = growth && this.statKeys.map((stat) => `${growth[stat]}:${details[stat].title}`).join(',');

      if (growth && growthKey !== shownGrowth) {
        shownGrowth = growthKey;
        items.push({
          kind: 'growth',
          key: `growth-${view.section.id}-${view.section.rows[rowIndex].id}`,
          className: mapper.className(mapper.rowClassId(view, rowIndex)),
          growth,
          details,
        });
      }

      items.push(this.levelItem(view, rowIndex, focused));
    };

    chain.forEach((view, linkIndex) => {
      const next = chain[linkIndex + 1];
      const rows = view.section.rows;
      const cutRowId = next?.section.exam?.afterRowId;
      const lastIndex = next ? (cutRowId === null ? -1 : rows.findIndex((row) => row.id === cutRowId)) : rows.length - 1;

      for (let rowIndex = 0; rowIndex <= lastIndex; rowIndex++) {
        const before = rowIndex === 0 ? null : rows[rowIndex - 1].id;

        if (this.childrenAt(view, before).length > 0) {
          items.push(this.fork(view, before, mapper.levelOf(view, rowIndex), view.section.id));
        }

        pushLevel(view, rowIndex);
      }

      if (next) {
        const exam = next.section.exam!;

        items.push(this.fork(view, cutRowId ?? null, next.firstLevel, next.section.id));
        items.push({
          kind: 'branch',
          key: `branch-${next.section.id}`,
          label: exam.reclass
            ? `Reclass to ${mapper.className(exam.classId)}`
            : `${mapper.className(exam.classId)} exam ${exam.passed ? 'passed' : 'failed'} · ${exam.chance}%${
                exam.keepClass ? ` · stayed in ${mapper.className(next.classId)}` : ''
              }`,
          detail: exam.reclass
            ? `At Lv ${mapper.startLevelOf(next)}; no roll used`
            : `At Lv ${mapper.startLevelOf(next)}; uses the Lv ${next.firstLevel} roll; Lv ${next.firstLevel} comes from the roll after it`,
          examPrediction: mapper.experimental ? mapper.deterministic.branchExamPrediction(next) : null,
        });
      } else if (rows.length > 0 && this.childrenAt(view, rows.at(-1)!.id).length > 0) {
        items.push(this.fork(view, rows.at(-1)!.id, mapper.levelOf(view, rows.length), view.section.id));
      }
    });

    return items;
  });

  /** Experimental view: shows the RNG details behind a level-up prediction. */
  openPrediction(level: TimelineLevel): void {
    const prediction = level.prediction;
    if (!prediction) return;
    this.mapper().rngDetails.set({
      title: `${level.view.title} · Lv ${level.level}`,
      growth: prediction.result,
      observed: prediction.recorded ? prediction.observed : null,
      canFix: prediction.conflicts.length > 0,
    });
  }

  openExamPrediction(label: string, prediction: ExamPrediction): void {
    this.mapper().rngDetails.set({
      title: label,
      exam: { result: prediction.result, chance: prediction.chance, recordedPassed: prediction.recordedPassed },
    });
  }

  predictionStatus(prediction: RowPrediction): 'match' | 'conflict' | 'projected' {
    return !prediction.recorded ? 'projected' : prediction.conflicts.length ? 'conflict' : 'match';
  }

  predictionStatusForLevel(level: TimelineLevel): 'match' | 'conflict' | 'projected' {
    const status = this.predictionStatus(level.prediction!);
    return this.mapper().seedLocked() && status === 'projected'
      ? 'match'
      : status;
  }

  mobileLevelDescription(level: TimelineLevel): string {
    const descriptions = [`Lv ${level.level}`];
    if (level.rerollCandidate) descriptions.push('reroll candidate: at most two stats increased');
    if (level.prediction) {
      const status = this.predictionStatusForLevel(level);
      descriptions.push(this.mapper().seedLocked() && !level.prediction.recorded ? 'seed-verified growth (read-only)'
        : status === 'conflict' ? 'recorded growth differs from the prediction'
        : status === 'match' ? 'recorded growth matches the prediction' : 'predicted growth');
    }
    return descriptions.join('; ');
  }

  /** The automatic seed search's progress as a whole percentage, while it is scanning. */
  searchProgress(): number | null {
    const finder = this.mapper().seedFinder;
    return this.mapper().experimental && finder.status() === 'searching' ? Math.floor(finder.progress() * 100) : null;
  }

  examPredictionLabel(prediction: ExamPrediction): string {
    return `Predicted ${prediction.result.passed ? 'pass' : 'fail'} (roll ${rollPercent(prediction.result.roll).toFixed(4)}%)`
      + (prediction.conflict ? ' — differs from the recorded result' : '');
  }

  asLevel(item: TimelineItem): TimelineLevel | null {
    return item.kind === 'level' ? item : null;
  }

  asFork(item: TimelineItem): TimelineFork | null {
    return item.kind === 'fork' ? item : null;
  }

  asBranch(item: TimelineItem): TimelineBranch | null {
    return item.kind === 'branch' ? item : null;
  }

  asGrowth(item: TimelineItem): TimelineGrowth | null {
    return item.kind === 'growth' ? item : null;
  }

  focusBranch(sectionId: number): void {
    this.focusId.set(sectionId);
  }

  onTimelineChange(value: string): void {
    this.focusId.set(value === 'current' ? null : Number(value));
  }

  toggle(item: TimelineLevel, stat: StatKey): void {
    if (!item.editable || this.mapper().isStatLockedAt(item.view, item.rowIndex, stat)) return;

    const growth = this.mapper().rowGrowth(item.view, item.rowIndex)?.[stat] ?? 0;
    const shown = item.marks[stat];
    const value = growth > 100 ? (shown >= 2 ? 1 : 2) : (shown > 0 ? 0 : 1);
    this.mapper().setSharedMark(item.view, item.rowIndex, stat, value);
  }

  mountIcon(item: TimelineLevel): string | null {
    return item.mount ? mountIconUrl(item.mount.type, isEquippedMount(item.mount)) : null;
  }

  branchFrom(item: TimelineLevel): void {
    this.mapper().openBranchAt(item.view, item.rowIndex);
  }

  removeLastLevel(view: SectionView): void {
    const last = view.section.rows.at(-1);

    if (last && view.section.rows.length > 1) {
      this.mapper().removeLevel(view, last);
    }
  }

  removeBranch(view: SectionView): void {
    const parentId = view.section.exam?.parentId ?? null;

    this.mapper().removeSection(view);
    if (this.focusId() !== null) {
      this.focusId.set(parentId);
    }
  }

}
