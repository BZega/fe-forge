import { afterNextRender, afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, Injector, input, OnInit, output, signal, viewChild } from '@angular/core';
import { DeterministicExamResult, rollPercent } from '../models/deterministic-growth';
import { describeBounds, knownOutcome, RollBounds } from '../models/seed-roll';
import { snapRank } from '../class-plan/class-plan.component';
import { SearchableSelectComponent, SelectItemGroup } from '../searchable-select/searchable-select.component';
import { ExamDraft } from '../services/seed-mapper-state.service';
import { GrowthRates, STAT_KEYS, STAT_LABELS } from '../models/growth.models';
import { isGuaranteedExamClass } from '../models/class-levels';

export type BranchMode = 'exam' | 'reclass';

export interface FloorSuggestion {
  id: number;
  name: string;
  boosts: GrowthRates;
}

@Component({
  selector: 'app-exam-dialog',
  imports: [SearchableSelectComponent],
  templateUrl: './exam-dialog.component.html',
  styleUrl: './exam-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamDialogComponent implements OnInit {
  readonly title = input('Exam taken');
  readonly context = input('');
  readonly classGroups = input<readonly SelectItemGroup[]>([]);
  readonly floorSuggestions = input<readonly FloorSuggestion[]>([]);
  readonly reclassGroups = input<readonly SelectItemGroup[]>([]);
  readonly initial = input<{ classId: number | null; chance: number; passed: boolean; keepClass?: boolean } | null>(
    null,
  );
  readonly initialMode = input<BranchMode>('exam');
  readonly canSwitchMode = input(true);
  readonly strBounds = input<RollBounds>({ lower: null, upper: null });
  readonly level = input<number | null>(null);
  readonly predictExam = input<((chance: number) => DeterministicExamResult) | null>(null);

  readonly classFocus = computed(() => this.focusFor(this.classGroups()));
  readonly reclassFocus = computed(() => this.focusFor(this.reclassGroups()));

  private focusFor(groups: readonly SelectItemGroup[]): string | null {
    const level = this.level();

    return level === null ? null : snapRank(level, groups);
  }

  readonly confirmed = output<ExamDraft>();
  readonly closed = output<void>();

  readonly mode = signal<BranchMode>('exam');
  readonly classId = signal<number | null>(null);
  readonly chanceText = signal('');
  readonly passed = signal<boolean | null>(null);
  readonly switchClass = signal(true);

  readonly reclassing = computed(() => this.mode() === 'reclass');
  readonly hasReclassOptions = computed(() => this.reclassGroups().some((group) => group.items.length > 0));
  readonly guaranteedExam = computed(() => !this.reclassing() && this.classGroups().some((group) =>
    group.items.some((item) => item.id === this.classId() && isGuaranteedExamClass({ name: item.name, rank: group.label }))));
  readonly showFloorClasses = signal(false);
  readonly floorTrigger = viewChild<ElementRef<HTMLButtonElement>>('floorTrigger');
  readonly floorClose = viewChild<ElementRef<HTMLButtonElement>>('floorClose');
  private readonly floorPanel = viewChild<ElementRef<HTMLElement>>('floorPanel');
  private readonly examPanel = viewChild<ElementRef<HTMLElement>>('examPanel');
  private readonly injector = inject(Injector);
  readonly statLabels = STAT_LABELS;
  readonly floorStats = computed(() => STAT_KEYS.filter((stat) => this.floorSuggestions().some((item) => item.boosts[stat] > 0)));

  readonly chance = computed(() => {
    const text = this.chanceText().trim();
    const value = Number(text);

    return text !== '' && Number.isInteger(value) && value >= 0 && value <= 100
      ? value
      : null;
  });

  readonly chanceInvalid = computed(
    () => this.chanceText().trim() !== '' && this.chance() === null,
  );

  readonly knownRange = computed(() => describeBounds(this.strBounds()));

  readonly forced = computed(() => {
    const chance = this.chance();

    return chance === null || this.predictExam() ? null : knownOutcome(this.strBounds(), chance);
  });

  readonly passUnavailable = computed(() => !this.predictExam() && !this.guaranteedExam() && knownOutcome(this.strBounds(), 100) === false);
  readonly failUnavailable = computed(() => this.guaranteedExam() || (!this.predictExam() && knownOutcome(this.strBounds(), 1) === true));

  readonly predicted = computed(() => {
    const chance = this.chance();
    const predict = this.predictExam();

    return chance === null || !predict ? null : predict(chance);
  });

  readonly predictedRoll = computed(() => {
    const roll = this.predicted()?.roll ?? this.predictExam()?.(0).roll;

    return roll === undefined ? '' : String(Math.floor(rollPercent(roll))).padStart(2, '0');
  });

  readonly outcome = computed(() => this.guaranteedExam() ? true : this.forced() ?? this.passed() ?? this.predicted()?.passed ?? null);

  readonly canConfirm = computed(() =>
    this.reclassing()
      ? this.classId() !== null
      : this.classId() !== null && this.chance() !== null && this.outcome() !== null,
  );

  constructor() {
    afterRenderEffect((onCleanup) => {
      const trigger = this.floorTrigger()?.nativeElement;
      const panel = this.floorPanel()?.nativeElement;
      const exam = this.examPanel()?.nativeElement;
      const win = panel?.ownerDocument.defaultView;
      if (!trigger || !panel || !exam || !win) return;

      const position = () => this.positionFloorClasses(trigger, panel, win);
      const observer = new ResizeObserver(position);
      observer.observe(trigger);
      observer.observe(panel);
      observer.observe(exam);
      win.addEventListener('resize', position);
      panel.ownerDocument.addEventListener('scroll', position, true);
      win.visualViewport?.addEventListener('resize', position);
      win.visualViewport?.addEventListener('scroll', position);
      position();
      onCleanup(() => {
        observer.disconnect();
        win.removeEventListener('resize', position);
        panel.ownerDocument.removeEventListener('scroll', position, true);
        win.visualViewport?.removeEventListener('resize', position);
        win.visualViewport?.removeEventListener('scroll', position);
      });
    });
  }

  private positionFloorClasses(trigger: HTMLElement, panel: HTMLElement, win: Window): void {
    const viewport = win.visualViewport;
    const margin = 16;
    const gap = 6;
    const left = (viewport?.offsetLeft ?? 0) + margin;
    const top = (viewport?.offsetTop ?? 0) + margin;
    const right = left + (viewport?.width ?? win.innerWidth) - 2 * margin;
    const bottom = top + (viewport?.height ?? win.innerHeight) - 2 * margin;
    panel.style.setProperty('--floor-width', `${Math.max(0, right - left)}px`);
    panel.style.setProperty('--floor-max-height', `${Math.max(0, bottom - top)}px`);
    const anchor = trigger.getBoundingClientRect();
    const size = panel.getBoundingClientRect();
    const below = anchor.bottom + gap;
    const above = anchor.top - gap - size.height;
    const desiredTop = below + size.height > bottom && above >= top ? above : below;
    panel.style.left = `${Math.max(left, Math.min(anchor.left, right - size.width))}px`;
    panel.style.top = `${Math.max(top, Math.min(desiredTop, bottom - size.height))}px`;
  }

  ngOnInit(): void {
    const initial = this.initial();

    this.mode.set(this.initialMode());

    if (initial) {
      this.classId.set(initial.classId);
      this.chanceText.set(String(initial.chance));
      this.passed.set(initial.passed);
      this.switchClass.set(!initial.keepClass);
      if (this.guaranteedExam()) this.selectOutcome(true);
    }
  }

  selectClass(classId: number | null): void {
    const wasGuaranteed = this.guaranteedExam();
    this.classId.set(classId);
    if (this.guaranteedExam()) {
      this.selectOutcome(true);
    } else if (wasGuaranteed) {
      this.chanceText.set('');
      this.passed.set(null);
    }
  }

  openFloorClasses(): void {
    this.showFloorClasses.set(true);
    afterNextRender(() => this.floorClose()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }

  selectFloorClass(classId: number): void {
    this.selectClass(classId);
    this.closeFloorClasses();
  }

  closeFloorClasses(): void {
    this.showFloorClasses.set(false);
    this.floorTrigger()?.nativeElement.focus({ preventScroll: true });
  }

  setMode(mode: BranchMode): void {
    if (mode === 'reclass' && !this.hasReclassOptions()) return;
    if (mode !== this.mode()) {
      this.selectClass(null);
      this.mode.set(mode);
    }
  }

  setChance(text: string): void {
    if (this.guaranteedExam()) return;
    this.chanceText.set(text);
    if (this.predictExam()) this.passed.set(null);
  }

  selectOutcome(passed: boolean): void {
    if (!passed && this.guaranteedExam()) return;
    this.chanceText.set(passed ? '100' : '1');
    this.passed.set(passed);
  }

  confirm(): void {
    const classId = this.classId();

    if (this.reclassing()) {
      if (classId !== null) {
        this.confirmed.emit({ classId, chance: 100, passed: true, reclass: true });
      }
      return;
    }

    const chance = this.chance();
    const passed = this.outcome();

    if (classId !== null && chance !== null && passed !== null) {
      this.confirmed.emit({ classId, chance, passed, reclass: false, keepClass: passed && !this.switchClass() });
    }
  }

  @HostListener('document:keydown.escape')
  close(): void {
    if (this.showFloorClasses()) this.closeFloorClasses();
    else this.closed.emit();
  }
}
