import { InjectionToken, signal, untracked } from '@angular/core';
import { advanceSeed, EXPERIMENTAL_RULES } from '../models/deterministic-growth';
import { STAT_KEYS } from '../models/growth.models';
import { compileSearch, ExamObservation, LevelObservation, SEED_SPACE_31, SeedObservation } from '../models/seed-search';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import type { IgnoredSeedEvent } from '../services/seed-mapper-state.service';
import { SeedRange, SeedScanOptions, SeedSearchRunner } from '../seed-search/seed-search-runner';
import type { DeterministicTimeline, TimelineEvent } from './deterministic-timeline';

/**
 * - idle: nothing searched yet.
 * - invalid: the entered data failed validation, so no search ran.
 * - searching: re-checking cached candidates, then scanning unchecked seeds, in the background.
 * - ambiguous: 2+ distinct candidates remain; the scan waits for more levels.
 * - found / none: every seed was checked and one candidate (or none) remains.
 * - stale: an earlier level changed, so the cache was cleared until the next level is added.
 */
export type SeedFinderStatus = 'idle' | 'invalid' | 'searching' | 'ambiguous' | 'found' | 'none' | 'stale';

export interface SeedFinderNotice {
  kind: 'found' | 'none';
  seed?: number;
  freshSearch?: boolean;
}

/** An observation before its offset from the search's first event is known. */
type UnplacedObservation = Omit<LevelObservation, 'offset'> | Omit<ExamObservation, 'offset'>;

/** One mapped event as the finder sees it: a stable key, a signature that changes with its data, and an observation. */
interface FinderEntry {
  slot: number;
  signature: string;
  observation: UnplacedObservation | null;
  /** Level-ups: increases shown and required, for validation. */
  check?: { level: number; shown: number; required: number };
}

export interface AutoSeedFinderOptions {
  runner?: SeedSearchRunner;
  /** Seeds to search; all 31-bit seeds by default. */
  space?: SeedRange;
  scan?: SeedScanOptions;
}

/** Overrides the automatic seed search (tests search a small range on the main thread). */
export const SEED_FINDER_OPTIONS = new InjectionToken<AutoSeedFinderOptions>('SEED_FINDER_OPTIONS');

/**
 * Finds the seed automatically. Each time a level is added, the levels entered so far are validated and a new
 * pass starts, interrupting any pass still running: the cached candidates are re-checked against the new data,
 * then the seeds not yet scanned are checked. Matches are cached as candidates; every other seed checked is
 * ruled out and never searched again.
 * When every seed has been checked, a single candidate becomes the seed; none pauses the search until an
 * earlier level changes. Changing any level already searched clears the cache, even if the change is reverted.
 */
export class AutoSeedFinder {
  readonly status = signal<SeedFinderStatus>('idle');
  /** Share of the current pass's candidates and unscanned seeds checked, 0–1. */
  readonly progress = signal(0);
  /** Distinct candidate groups found so far, capped at two. */
  readonly candidateCount = signal(0);
  /** Why the last search did not run. */
  readonly problem = signal<string | null>(null);
  readonly notice = signal<SeedFinderNotice | null>(null);
  readonly freshSearch = signal(false);

  /** Event keys searched so far, with the signature each had when last searched. */
  private readonly committed = signal<ReadonlyMap<string, string>>(new Map());
  private readonly stale = signal(false);
  private readonly runner: SeedSearchRunner;
  private readonly space: SeedRange;
  private base: number | null = null;
  /** Seeds not yet scanned. */
  private remaining: SeedRange[];
  /** Seeds matching every observation so far. */
  private candidates: Uint32Array[] = [];
  private groups: { seed: number; next: number; count: number }[] = [];
  private suspended = false;
  private savedCheckEvents: IgnoredSeedEvent[] | null = null;

  constructor(
    private readonly timeline: DeterministicTimeline,
    private readonly mapper: SeedMapperPageComponent,
    private readonly options: AutoSeedFinderOptions = {},
  ) {
    this.runner = options.runner ?? new SeedSearchRunner();
    this.space = options.space ?? { start: 0, end: SEED_SPACE_31 };
    this.remaining = [{ ...this.space }];
  }

  /**
   * Call after a level is added to `view`. `pendingRowId` is a just-added row whose level-up is still to be
   * entered; it is left out until the next push.
   */
  push(view: SectionView, pendingRowId: number | null): void {
    if (this.timeline.settings().seed !== null) return;
    this.freshSearch.set(false);
    untracked(() => this.check());
    const keys = new Set(this.committed().keys());
    for (const event of this.timeline.eventsOf(view)) {
      const row = event.rowIndex >= 0 ? event.view.section.rows[event.rowIndex] : null;
      if ((event.kind === 'level' && (row?.predicted || row?.id === pendingRowId || row?.seedSearchIgnoredLevel))
        || (event.kind === 'exam' && (row ? row.seedSearchIgnoredExam : event.view.section.seedSearchIgnoredBranchExam))) continue;
      keys.add(eventKey(event));
    }
    const entries = this.collect(keys);
    this.committed.set(new Map([...entries].map(([key, entry]) => [key, entry.signature])));
    this.stale.set(false);
    if (this.suspended) return;
    this.pause();
    const problem = validate([...entries.values()]);
    this.problem.set(problem);
    if (problem) {
      this.status.set('invalid');
      return;
    }
    this.search([...entries.values()]);
  }

  /** Checks the focused branch and its ancestors, retaining candidates for later additions. */
  checkSaved(view: SectionView): void {
    this.reset();
    const allEvents = this.mapper.sectionViews().flatMap((section) => this.timeline.eventsOf(section));
    this.savedCheckEvents = allEvents.map((event) => ({
      sectionId: event.view.section.id,
      rowId: event.rowIndex < 0 ? null : event.view.section.rows[event.rowIndex].id,
      kind: event.kind,
    }));
    this.push(view, null);
    if (this.status() === 'invalid' || this.status() === 'idle') this.savedCheckEvents = null;
  }

  reset(): void {
    this.pause();
    this.committed.set(new Map());
    this.stale.set(false);
    this.base = null;
    this.remaining = [{ ...this.space }];
    this.candidates = [];
    this.groups = [];
    this.suspended = false;
    this.savedCheckEvents = null;
    this.status.set('idle');
    this.progress.set(0);
    this.candidateCount.set(0);
    this.problem.set(null);
    this.notice.set(null);
    this.freshSearch.set(false);
  }

  /** Clears the cache when anything already searched has changed. Run from an effect so it follows the map. */
  check(): void {
    const committed = this.committed();
    if (this.stale() || committed.size === 0) return;
    const entries = this.collect(new Set(committed.keys()));
    for (const [key, signature] of committed) {
      if (entries.get(key)?.signature !== signature) {
        untracked(() => this.invalidate());
        return;
      }
    }
  }

  dismissNotice(): void {
    this.notice.set(null);
  }

  dispose(): void {
    this.pause();
  }

  private invalidate(): void {
    this.pause();
    this.mapper.discardCheckedSeed();
    this.base = null;
    this.remaining = [{ ...this.space }];
    this.candidates = [];
    this.groups = [];
    this.suspended = false;
    this.savedCheckEvents = null;
    this.stale.set(true);
    this.status.set('stale');
    this.progress.set(0);
    this.candidateCount.set(0);
    this.problem.set(null);
  }

  private pause(): void {
    if (!this.runner.running) return;
    const left = this.runner.cancelWork();
    this.remaining = left.ranges;
    this.candidates.push(...left.candidates);
  }

  private search(entries: FinderEntry[]): void {
    const observed = entries.filter((entry) => entry.observation);
    if (observed.length === 0) {
      this.status.set('idle');
      return;
    }
    const base = Math.min(...observed.map((entry) => entry.slot));
    if (base !== this.base) {
      this.base = base;
      this.remaining = [{ ...this.space }];
      this.candidates = [];
    }
    const compiled = compileSearch({
      observations: observed.map((entry) => ({ ...entry.observation!, offset: entry.slot - base }) as SeedObservation),
      rules: EXPERIMENTAL_RULES,
    });
    this.status.set('searching');
    this.progress.set(0);
    this.groups = [];
    this.candidateCount.set(0);
    // Survivors and new matches are cached as they arrive; anything left unchecked comes back through pause().
    const work = { ranges: this.remaining, candidates: this.candidates };
    this.candidates = [];
    this.runner.run(compiled, work, {
      matches: (seeds) => {
        this.candidates.push(seeds);
        for (const seed of seeds) this.recordCandidate(seed);
        this.candidateCount.set(this.groups.length);
        if (this.groups.length >= 2) this.savedCheckEvents = null;
      },
      progress: (done, total) => this.progress.set(total > 0 ? done / total : 1),
      finished: (left) => {
        this.remaining = left.ranges;
        this.candidates.push(...left.candidates);
        this.progress.set(1);
        this.candidateCount.set(this.groups.length);
        if (this.groups.length >= 2) {
          this.savedCheckEvents = null;
          this.status.set('ambiguous');
        } else {
          this.conclude();
        }
      },
    }, this.options.scan);
  }

  private recordCandidate(seed: number): void {
    if (this.groups.length >= 2) return;
    const next = advanceSeed(seed);
    const group = this.groups.find((candidate) => candidate.next === next);
    if (group) group.count++;
    else this.groups.push({ seed, next, count: 1 });
  }

  private conclude(): void {
    const [group] = this.groups;
    const base = this.base!;
    // The search is over either way, so release the caches; a later search starts from the full seed space.
    this.releaseCache();
    if (!group) {
      const ignored = this.savedCheckEvents;
      if (ignored !== null) {
        this.mapper.ignoreSavedSeedEvents(ignored);
        this.committed.set(new Map());
        this.savedCheckEvents = null;
        this.freshSearch.set(true);
        this.mapper.persistCheckedSeed();
      } else {
        this.suspended = true;
      }
      this.status.set('none');
      this.notice.set({ kind: 'none', ...(ignored === null ? {} : { freshSearch: true }) });
      return;
    }
    // Equivalent candidates share every seed after the first event, so anchor there.
    const anchor = group.count === 1 ? { seed: group.seed, slot: base } : { seed: group.next, slot: base + 1 };
    this.status.set('found');
    this.mapper.updateDeterministicSettings({ ...anchor, source: 'search' });
    this.mapper.persistCheckedSeed();
    this.notice.set({ kind: 'found', seed: anchor.seed });
  }

  /** Drops the candidate cache and the record of scanned seeds. */
  private releaseCache(): void {
    this.base = null;
    this.remaining = [{ ...this.space }];
    this.candidates = [];
    this.groups = [];
  }

  /** Entries for the given event keys, from every timeline of the map. */
  private collect(keys: ReadonlySet<string>): Map<string, FinderEntry> {
    const entries = new Map<string, FinderEntry>();
    const mapper = this.mapper;
    for (const view of mapper.sectionViews()) {
      const exam = view.section.exam;
      const branchKey = `B:${view.section.id}`;
      if (exam && view.exam && !exam.reclass && keys.has(branchKey)) {
        entries.set(branchKey, examEntry(view.exam.slot, exam.chance, exam.passed));
      }
      view.section.rows.forEach((row, rowIndex) => {
        const examKey = `E:${view.section.id}:${row.id}`;
        const levelKey = `L:${view.section.id}:${row.id}`;
        if (!keys.has(examKey) && !keys.has(levelKey)) return;
        const slot = mapper.slotOf(view, rowIndex);
        if (row.exam && keys.has(examKey)) entries.set(examKey, examEntry(slot - 1, row.exam.chance, row.exam.passed));
        if (keys.has(levelKey)) entries.set(levelKey, this.levelEntry(view, rowIndex, slot));
      });
    }
    return entries;
  }

  private levelEntry(view: SectionView, rowIndex: number, slot: number): FinderEntry {
    const level = this.mapper.levelOf(view, rowIndex);
    const rates = this.mapper.rowGrowth(view, rowIndex);
    if (!rates) return { slot, signature: `L|${slot}|${level}|none`, observation: null };
    const room = this.timeline.roomAt(view, rowIndex);
    const minimum = this.timeline.minimumAt(level);
    const { observed } = this.timeline.observedAt(view, rowIndex);
    const known = Object.fromEntries(STAT_KEYS.map((stat) => [stat, observed[stat]]));
    const shown = STAT_KEYS.filter((stat) => observed[stat]).length;
    const eligible = STAT_KEYS.filter((stat) => rates[stat] > 0 && room[stat] > 0).length;
    return {
      slot,
      signature: ['L', slot, level, STAT_KEYS.map((stat) => `${rates[stat]}/${room[stat]}/${observed[stat] ? 1 : 0}`).join(','), minimum].join('|'),
      observation: { kind: 'level', rates, room, minimum, known },
      check: { level, shown, required: Math.min(minimum, eligible) },
    };
  }
}

function eventKey(event: TimelineEvent): string {
  if (event.kind === 'exam' && event.rowIndex < 0) return `B:${event.view.section.id}`;
  const rowId = event.view.section.rows[event.rowIndex].id;
  return `${event.kind === 'exam' ? 'E' : 'L'}:${event.view.section.id}:${rowId}`;
}

/** Exams at 0% or 100% always fail or pass, so they say nothing about the seed. */
function examEntry(slot: number, chance: number, passed: boolean): FinderEntry {
  return {
    slot,
    signature: ['E', slot, chance, passed ? 1 : 0].join('|'),
    observation: chance > 0 && chance < 100 ? { kind: 'exam', chance, passed } : null,
  };
}

/** Level-ups before Part 3 must show the minimum number of increases (fewer only when stats are capped). */
function validate(entries: readonly FinderEntry[]): string | null {
  const failing = entries
    .flatMap((entry) => (entry.check && entry.check.shown < entry.check.required ? [entry.check] : []))
    .sort((first, second) => first.level - second.level)[0];
  if (!failing) return null;
  return `Lv ${failing.level} shows ${failing.shown} stat increase${failing.shown === 1 ? '' : 's'}, but level-ups before Part 3 raise at least ${failing.required}. `
    + 'Correct it, or set the level Part 3 begins at, then add a level to search again.';
}
