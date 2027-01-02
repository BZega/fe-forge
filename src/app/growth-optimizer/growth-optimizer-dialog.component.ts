import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, input, OnInit, output, signal } from '@angular/core';
import { RNG_STAT_ORDER } from '../models/deterministic-growth';
import { fromStatArray, OptimizerClass, OptimizerResult, PlanStep } from '../models/growth-optimizer';
import { characterKey, GrowthRates, Mount, STAT_KEYS, STAT_LABELS, StatKey } from '../models/growth.models';
import { CAMPAIGN_ROUTES, CampaignRoute, mountAccess } from '../models/optimizer-route';
import { SIGNATURE_MOUNTS } from '../models/recruitment.models';
import type { SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { MAX_LEVEL } from '../services/seed-mapper-state.service';
import { DLC_CLASS_NAMES } from '../services/spoiler.service';
import { GrowthOptimizerRunner, OptimizerProgress } from './growth-optimizer-runner';
import {
  captureTimeline, OptimizerContext, OptimizerInputError, planSnapshot, prepareOptimization, PreparedOptimization, TimelineSource,
} from './optimizer-timeline';

/** Search passes by depth. Each depth repeats the one before it, so a deeper search is never worse. */
export const SEARCH_DEPTHS = [
  { key: 'quick', label: 'Quick', widths: [8] },
  { key: 'standard', label: 'Standard', widths: [8, 24] },
  { key: 'deep', label: 'Deep', widths: [8, 24, 64] },
] as const;
type SearchDepth = (typeof SEARCH_DEPTHS)[number]['key'];

interface MountOption {
  mount: Mount;
  availability: string;
}

interface PlanEntry {
  level: number;
  text: string;
  floors: string;
}

interface ResultRow {
  label: string;
  values: number[];
  signed?: boolean;
}

@Component({
  selector: 'app-growth-optimizer-dialog',
  imports: [DecimalPipe],
  templateUrl: './growth-optimizer-dialog.component.html',
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', './growth-optimizer-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GrowthOptimizerDialogComponent implements OnInit {
  readonly mapper = input.required<SeedMapperPageComponent>();
  readonly closed = output<void>();

  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;
  readonly routes = CAMPAIGN_ROUTES;
  readonly depths = SEARCH_DEPTHS;
  readonly bonds = [1, 2, 3, 4, 5];
  readonly maxLevel = MAX_LEVEL;

  readonly route = signal<CampaignRoute | null>(null);
  readonly lockedLevel = signal<number>(1);
  readonly part3Level = signal<number | null>(null);
  readonly targets = signal<ReadonlySet<StatKey>>(new Set());
  readonly maxExams = signal<number>(12);
  readonly maxFailures = signal<number>(0);
  readonly maxChance = signal<number>(80);
  readonly depth = signal<SearchDepth>('standard');
  readonly includeDlc = signal(false);
  readonly enabledMounts = signal<ReadonlyMap<number, number>>(new Map());

  readonly error = signal<string | null>(null);
  readonly progress = signal<OptimizerProgress | null>(null);
  readonly elapsed = signal(0);
  readonly result = signal<{ prepared: PreparedOptimization; result: OptimizerResult } | null>(null);
  readonly source = signal<TimelineSource | null>(null);
  private readonly context = signal<OptimizerContext | null>(null);
  private readonly runner = new GrowthOptimizerRunner();
  private startedAt = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.runner.cancel());
  }

  ngOnInit(): void {
    const mapper = this.mapper();
    const source = captureTimeline(mapper);
    const context = mapper.optimizerContext();
    this.context.set(context);
    this.source.set(source);
    if (!source || !context) return;
    this.lockedLevel.set(source.recordedLevel);
    this.part3Level.set(mapper.deterministic.settings().part3Level);
    if (mapper.setupSource() === 'recruited') {
      this.route.set(CAMPAIGN_ROUTES.find((route) => route === mapper.recruitmentRouteKey()) ?? null);
    }
    const planned = new Set(source.levels.map((entry) => entry.classId));
    this.includeDlc.set(context.usableClasses.some((unitClass) => planned.has(unitClass.id) && DLC_CLASS_NAMES.has(unitClass.name)));

    const mounts = new Map<number, number>();
    const signature = SIGNATURE_MOUNTS[characterKey(context.unitName)];
    const own = signature && context.mounts.find((mount) => mount.name === signature.mount);
    if (own) mounts.set(own.id, signature.bondLevel);
    for (const { mountId, bondLevel } of source.levels) {
      if (mountId !== null && bondLevel !== null) mounts.set(mountId, Math.max(bondLevel, mounts.get(mountId) ?? 0));
    }
    this.enabledMounts.set(mounts);
  }

  readonly hasDlcClasses = computed(() => {
    const context = this.context();
    return !!context?.usableClasses.some((unitClass) => DLC_CLASS_NAMES.has(unitClass.name) && context.isVisibleClass(unitClass));
  });

  readonly mountOptions = computed<MountOption[]>(() => {
    const context = this.context();
    if (!context) return [];
    const types = new Set(context.usableClasses.map((unitClass) => context.mountTypeOf(unitClass.name)));
    const own = SIGNATURE_MOUNTS[characterKey(context.unitName)]?.mount ?? null;
    const part3 = this.part3Level();
    return context.mounts
      .filter((mount) => types.has(mount.type) && mount.name !== mount.type
        && (context.isVisibleMount(mount) || this.enabledMounts().has(mount.id)))
      .map((mount) => {
        const access = mountAccess(mount, own);
        const anyLevel = access === 'signature' || (access === 'ordinary' && this.route() === 'Cai');
        return { mount, availability: anyLevel ? 'Any level' : part3 === null ? 'Needs Part 3' : `From Lv ${part3}` };
      });
  });

  readonly mountRule = computed(() => {
    if (this.mountOptions().length === 0) return '';
    const part3 = this.part3Level();
    const later = part3 === null ? '' : ` From Lv ${part3}, any mount you have can be used.`;
    if (this.route() === null) return 'Which mounts can be used before Part 3 depends on the route.';
    return this.route() === 'Cai'
      ? `On Cai’s route, mounts can be used before Part 3, except Black Horse, Black Bau, Red Bau and Red Falicorn.${later}`
      : `On this route, mounted classes use their base mount (no growth bonus) before Part 3, except for a character’s own mount.${later}`;
  });

  /** The stats at the current level, recalculated as the current level or Part 3 level changes. */
  private readonly start = computed<{ stats: GrowthRates; notices: string[] } | string | null>(() => {
    if (!this.source() || !this.context()) return null;
    try {
      const { locked } = this.prepare(new Set<StatKey>(['hp']), this.route() ?? 'Cai');
      return { stats: fromStatArray(locked.stats), notices: this.route() ? locked.notices : [] };
    } catch (error) {
      return messageOf(error);
    }
  });
  readonly startProblem = computed(() => {
    const start = this.start();
    return typeof start === 'string' ? start : null;
  });
  readonly startStats = computed(() => {
    const start = this.start();
    return typeof start === 'string' ? null : start;
  });

  readonly startClass = computed(() => {
    const source = this.source();
    const level = source?.levels.filter((entry) => entry.level <= this.lockedLevel()).at(-1);
    return source ? this.mapper().className(level?.classId ?? source.start.classId) : '';
  });

  toggleTarget(stat: StatKey): void {
    this.targets.update((targets) => {
      const next = new Set(targets);
      if (!next.delete(stat)) next.add(stat);
      return next;
    });
  }

  selectTargets(all: boolean): void {
    this.targets.set(new Set(all ? STAT_KEYS : []));
  }

  setRoute(value: string): void {
    this.route.set(CAMPAIGN_ROUTES.find((route) => route === value) ?? null);
  }

  setDepth(value: string): void {
    this.depth.set(SEARCH_DEPTHS.find((depth) => depth.key === value)?.key ?? 'standard');
  }

  /** Reads a whole number, keeping it within range and restoring the last value if it is not a number. */
  setNumber(event: Event, target: { (): number; set(value: number): void }, min: number, max: number): void {
    const field = event.target as HTMLInputElement;
    const value = field.value.trim() === '' ? NaN : Number(field.value);
    if (Number.isFinite(value)) target.set(Math.max(min, Math.min(max, Math.round(value))));
    field.value = String(target());
  }

  setPart3(event: Event): void {
    const field = event.target as HTMLInputElement;
    const value = field.value.trim() === '' ? NaN : Number(field.value);
    this.part3Level.set(Number.isFinite(value) ? Math.max(1, Math.min(MAX_LEVEL, Math.round(value))) : null);
    field.value = String(this.part3Level() ?? '');
  }

  setMount(mountId: number, bond: string): void {
    this.enabledMounts.update((mounts) => {
      const next = new Map(mounts);
      if (bond === '') next.delete(mountId);
      else next.set(mountId, Number(bond));
      return next;
    });
  }

  setAllMounts(bond: string): void {
    for (const { mount } of this.mountOptions()) this.setMount(mount.id, bond);
  }

  run(): void {
    const route = this.route();
    if (!route) {
      this.error.set('Choose your route.');
      return;
    }
    let prepared: PreparedOptimization;
    try {
      prepared = this.prepare(this.targets(), route);
    } catch (error) {
      this.error.set(messageOf(error));
      return;
    }
    this.error.set(null);
    this.result.set(null);
    this.startedAt = Date.now();
    this.elapsed.set(0);
    this.progress.set({ progress: 0, level: prepared.request.startLevel, evaluated: 0 });
    this.runner.run(prepared.request, {
      progress: (progress) => {
        this.progress.set(progress);
        this.elapsed.set(Date.now() - this.startedAt);
      },
      finished: (result) => {
        this.progress.set(null);
        this.result.set({ prepared, result });
      },
      failed: (message) => {
        this.progress.set(null);
        this.error.set(message);
      },
    });
  }

  cancel(): void {
    this.runner.cancel();
    this.progress.set(null);
  }

  adjust(): void {
    this.result.set(null);
    this.error.set(null);
  }

  save(): void {
    const found = this.result();
    const context = this.context();
    if (!found || !context) return;
    const { prepared, result } = found;
    const chosen = STAT_KEYS.filter((stat) => prepared.settings.targets.includes(RNG_STAT_ORDER.indexOf(stat)));
    const goal = chosen.length === STAT_KEYS.length ? 'All Stats' : chosen.map((stat) => STAT_LABELS[stat]).join(' ');
    this.error.set(this.mapper().saveOptimizedPlan(prepared.source.map, `${context.unitName} · Optimized ${goal}`,
      (snapshot) => planSnapshot(snapshot, prepared, result.best.steps)));
  }

  readonly resultRows = computed<ResultRow[]>(() => {
    const found = this.result();
    if (!found) return [];
    const { prepared, result } = found;
    const now = fromStatArray(prepared.locked.stats);
    const best = fromStatArray(result.best.stats);
    const current = result.current && fromStatArray(result.current.stats);
    return [
      { label: `Now (Lv ${prepared.request.startLevel})`, values: STAT_KEYS.map((stat) => now[stat]) },
      ...(current ? [{ label: 'Your plan', values: STAT_KEYS.map((stat) => current[stat]) }] : []),
      { label: 'Best found', values: STAT_KEYS.map((stat) => best[stat]) },
      ...(current ? [{ label: 'Change', values: STAT_KEYS.map((stat) => best[stat] - current[stat]), signed: true }] : []),
      { label: `Left to ${MAX_LEVEL}`, values: STAT_KEYS.map((stat) => MAX_LEVEL - best[stat]) },
    ];
  });

  /** When each chosen stat reaches its maximum. */
  readonly maxedStats = computed(() => {
    const found = this.result();
    if (!found) return [];
    const { settings, locked } = found.prepared;
    return STAT_KEYS.flatMap((stat) => {
      const index = RNG_STAT_ORDER.indexOf(stat);
      if (!settings.targets.includes(index) || locked.stats[index] >= MAX_LEVEL) return [];
      const step = found.result.best.steps.find((entry) => entry.statsAfter[index] >= MAX_LEVEL);
      return step ? [`${STAT_LABELS[stat]} at Lv ${step.level}`] : [];
    });
  });

  readonly planEntries = computed<PlanEntry[]>(() => {
    const found = this.result();
    if (!found) return [];
    const { request, catalog } = found.prepared;
    let previous = request.profiles[request.startProfile];
    return found.result.best.steps.flatMap((step) => {
      const profile = request.profiles[step.profile];
      const parts = describeEvent(step, catalog.classes);
      const mountDiffers = profile.mountId !== null && (profile.mountId !== previous.mountId || profile.bondLevel !== previous.bondLevel);
      if (mountDiffers && (profile.access !== 'base' || profile.classIndex === previous.classIndex)) {
        const mount = this.context()?.mounts.find((candidate) => candidate.id === profile.mountId);
        parts.push(profile.access === 'base' ? 'use the base mount' : `ride ${mount?.name} (Bond ${profile.bondLevel})`);
      }
      previous = profile;
      if (!parts.length) return [];
      const text = parts.join(', ');
      const floors = STAT_KEYS.flatMap((stat) => {
        const points = step.floorBoost[RNG_STAT_ORDER.indexOf(stat)];
        return points > 0 ? [`+${points} ${STAT_LABELS[stat]}`] : [];
      }).join(', ');
      return [{ level: step.level, text: text.charAt(0).toUpperCase() + text.slice(1), floors }];
    });
  });

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }

  private prepare(targets: ReadonlySet<StatKey>, route: CampaignRoute): PreparedOptimization {
    const source = this.source();
    const context = this.context();
    if (!source || !context) throw new OptimizerInputError('Select a timeline first.');
    const includeDlc = this.includeDlc();
    return prepareOptimization(this.mapper(), context, source, {
      lockedLevel: this.lockedLevel(), route, part3Level: this.part3Level(),
      targets: RNG_STAT_ORDER.flatMap((stat, index) => targets.has(stat) ? [index] : []),
      maxExams: this.maxExams(), maxFailures: this.maxFailures(), maxChance: this.maxChance(),
      suggestClass: (unitClass) => context.isVisibleClass(unitClass) && (includeDlc || !DLC_CLASS_NAMES.has(unitClass.name)),
      enabledMounts: this.enabledMounts(),
      beamWidths: [...SEARCH_DEPTHS.find((depth) => depth.key === this.depth())!.widths],
    });
  }
}

function describeEvent(step: PlanStep, classes: readonly OptimizerClass[]): string[] {
  const { event } = step;
  if (event.kind === 'stay') return [];
  const unitClass = classes[event.classIndex];
  if (event.kind === 'reclass') return [`reclass to ${unitClass.name}`];
  if (!event.passed) return [`fail the ${unitClass.name} exam (needs a chance of ${event.chance}% or lower)`];
  const chance = unitClass.guaranteedExam ? 'always passes' : `needs ${event.chance}% or higher`;
  return [`pass the ${unitClass.name} exam (${chance})`, event.keepClass ? 'stay in your class' : 'switch to it'];
}

function messageOf(error: unknown): string {
  if (!(error instanceof OptimizerInputError)) console.error('Could not prepare the stat optimizer.', error);
  return error instanceof Error ? error.message : String(error);
}
