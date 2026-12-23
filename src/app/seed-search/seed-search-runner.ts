import { CompiledSearch, findMatch, matchesSeed } from '../models/seed-search';

/** Seeds [start, end). */
export interface SeedRange {
  start: number;
  end: number;
}

/** One search pass: cached candidates to re-check and seed ranges not yet scanned. */
export interface SeedWork {
  ranges: SeedRange[];
  candidates: Uint32Array[];
}

/** Asks a worker to check every seed in [start, end), or to re-check a list of candidate seeds. */
export type SeedScanRequest =
  | { compiled: CompiledSearch; start: number; end: number; batchMatches?: boolean }
  | { compiled: CompiledSearch; candidates: Uint32Array };

/**
 * Everything below `cursor` has been checked (a seed for ranges, an index for candidate lists); `match` is set
 * when the seed at `cursor - 1` matched, and `matches` holds every match since the previous update.
 */
export interface SeedScanUpdate {
  cursor: number;
  match?: number;
  matches?: Uint32Array;
  done?: boolean;
}

export interface SeedScanHandlers {
  /** A matching seed. Return true to stop the scan. */
  match(seed: number): boolean;
  /** Collect all matches in batches; unlike match, this cannot stop the scan early. */
  matches?(seeds: Uint32Array): void;
  /** The seeds still unchecked, after each update. */
  progress(remaining: SeedRange[]): void;
  /** The scan ended: `remaining` is empty when every seed was checked, or holds the unchecked seeds after a stop. */
  finished(remaining: SeedRange[]): void;
}

export interface SeedWorkHandlers {
  /** Candidates that still match and new matches from the ranges, in batches. */
  matches(seeds: Uint32Array): void;
  /** Candidates and seeds checked so far in this pass, out of the pass's total. */
  progress(done: number, total: number): void;
  /** Every candidate and seed was checked. */
  finished(remaining: SeedWork): void;
}

export interface SeedScanOptions {
  workers?: number;
  /** Seeds per work unit handed to a worker. */
  chunk?: number;
  /** Cached candidates per work unit handed to a worker. */
  candidateChunk?: number;
  /** Seeds per main-thread slice when workers are unavailable. */
  sliceSize?: number;
}

/** Seeds per work unit: about two seconds for one thread. */
export const SCAN_CHUNK = 1 << 24;
/** Candidates per work unit; each passes more checks than a typical seed, so units are smaller. */
export const CANDIDATE_CHUNK = 1 << 20;

/** A range of seeds, or (with `seeds`) indexes [start, end) of a candidate list. */
interface Unit {
  start: number;
  end: number;
  seeds?: Uint32Array;
}

interface Events {
  match?(seed: number): boolean;
  matches?(seeds: Uint32Array): void;
  progress(done: number, total: number, remaining: () => SeedWork): void;
  finished(remaining: SeedWork): void;
}

type WorkerFactory = () => Worker;
type Step = Unit | 'continue' | null;

const defaultWorker: WorkerFactory = () => new Worker(new URL('./seed-search.worker', import.meta.url), { type: 'module' });

/** Counts the seeds in a list of ranges. */
export function rangeSize(ranges: readonly SeedRange[]): number {
  return ranges.reduce((sum, range) => sum + range.end - range.start, 0);
}

/**
 * Re-checks cached candidates and scans seed ranges across a pool of Web Workers so the page stays responsive.
 * A pass can stop at any time and reports exactly which candidates and seeds remain unchecked, so a later pass
 * resumes where it left off. Without Worker support it works in short main-thread slices.
 */
export class SeedSearchRunner {
  private workers: Worker[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private remaining: (() => SeedWork) | null = null;

  constructor(private readonly createWorker: WorkerFactory | null = typeof Worker === 'undefined' ? null : defaultWorker) {}

  get running(): boolean {
    return this.remaining !== null;
  }

  scan(compiled: CompiledSearch, ranges: readonly SeedRange[], handlers: SeedScanHandlers, options: SeedScanOptions = {}): void {
    const matches = handlers.matches;
    this.execute(compiled, rangeUnits(ranges, Math.max(1, options.chunk ?? SCAN_CHUNK)), !!matches, {
      match: (seed) => handlers.match(seed),
      matches: matches && ((seeds) => matches.call(handlers, seeds)),
      progress: (_done, _total, remaining) => handlers.progress(remaining().ranges),
      finished: (remaining) => handlers.finished(remaining.ranges),
    }, options);
  }

  /** Re-checks the cached candidates, then scans the unchecked ranges, reporting every match. */
  run(compiled: CompiledSearch, work: SeedWork, handlers: SeedWorkHandlers, options: SeedScanOptions = {}): void {
    const chunk = Math.max(1, options.chunk ?? SCAN_CHUNK);
    const candidateChunk = Math.max(1, options.candidateChunk ?? Math.min(chunk, CANDIDATE_CHUNK));
    this.execute(compiled, [...candidateUnits(work.candidates, candidateChunk), ...rangeUnits(work.ranges, chunk)], true, {
      matches: (seeds) => handlers.matches(seeds),
      progress: (done, total) => handlers.progress(done, total),
      finished: (remaining) => handlers.finished(remaining),
    }, options);
  }

  /** Stops the scan without reporting and returns the seeds it had not checked (empty when idle). */
  cancel(): SeedRange[] {
    return this.cancelWork().ranges;
  }

  /** Stops the pass without reporting and returns the candidates and seeds it had not checked. */
  cancelWork(): SeedWork {
    const left = this.remaining?.() ?? { ranges: [], candidates: [] };
    this.stop();
    return left;
  }

  private execute(compiled: CompiledSearch, queue: Unit[], batch: boolean, events: Events, options: SeedScanOptions): void {
    this.cancel();
    const total = queue.reduce((sum, unit) => sum + unit.end - unit.start, 0);
    let done = 0;
    const inflight = new Map<object, Unit & { cursor: number }>();
    const remaining = (): SeedWork => {
      const work: SeedWork = { ranges: [], candidates: [] };
      const add = (unit: Unit, cursor: number) => {
        if (cursor >= unit.end) return;
        if (unit.seeds) work.candidates.push(unit.seeds.subarray(cursor, unit.end));
        else work.ranges.push({ start: cursor, end: unit.end });
      };
      inflight.forEach((unit) => add(unit, unit.cursor));
      queue.forEach((unit) => add(unit, unit.start));
      return work;
    };
    const end = () => {
      const left = remaining();
      this.stop();
      events.finished(left);
    };
    const take = (key: object): Unit => {
      const next = queue.shift()!;
      inflight.set(key, { ...next, cursor: next.start });
      return next;
    };
    /** Applies one update: the next unit for this scanner, 'continue' within the current one, or null when finished. */
    const apply = (key: object, update: SeedScanUpdate): Step => {
      const unit = inflight.get(key);
      if (!unit || this.remaining !== remaining) return null;
      done += update.cursor - unit.cursor;
      unit.cursor = update.cursor;
      if (update.matches?.length) events.matches?.(update.matches);
      if (update.match !== undefined && events.match?.(update.match)) {
        end();
        return null;
      }
      if (!update.done) {
        events.progress(done, total, remaining);
        return 'continue';
      }
      inflight.delete(key);
      if (queue.length > 0) {
        const next = take(key);
        events.progress(done, total, remaining);
        return next;
      }
      if (inflight.size === 0) end();
      else events.progress(done, total, remaining);
      return null;
    };

    this.remaining = remaining;
    if (queue.length === 0) {
      end();
      return;
    }
    if (!this.createWorker) {
      const key = {};
      this.runOnMainThread(compiled, take(key), (update) => apply(key, update), options.sliceSize ?? 1 << 16, batch);
      return;
    }
    // Candidate units own compact arrays, so posting one copies only its own seeds.
    const request = (unit: Unit): SeedScanRequest => unit.seeds
      ? { compiled, candidates: unit.seeds }
      : { compiled, start: unit.start, end: unit.end, batchMatches: batch };
    const pool = Math.min(queue.length, Math.max(1, Math.min(options.workers ?? Math.max(1, (navigator.hardwareConcurrency || 2) - 1), 8)));
    for (let index = 0; index < pool; index++) {
      const worker = this.createWorker();
      this.workers.push(worker);
      worker.onmessage = ({ data }: MessageEvent<SeedScanUpdate>) => {
        const next = apply(worker, data);
        if (next === 'continue') return;
        if (next) {
          worker.postMessage(request(next));
        } else {
          worker.terminate();
        }
      };
      worker.postMessage(request(take(worker)));
    }
  }

  private stop(): void {
    this.remaining = null;
    this.workers.forEach((worker) => worker.terminate());
    this.workers = [];
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private runOnMainThread(compiled: CompiledSearch, first: Unit, apply: (update: SeedScanUpdate) => Step, slice: number, batch: boolean): void {
    let unit = first;
    let cursor = first.start;
    const step = () => {
      this.timer = null;
      const to = Math.min(unit.end, cursor + slice);
      const seeds = unit.seeds;
      if (seeds || batch) {
        const matches: number[] = [];
        if (seeds) {
          for (let index = cursor; index < to; index++) if (matchesSeed(compiled, seeds[index])) matches.push(seeds[index]);
        } else {
          for (let match = findMatch(compiled, cursor, to); match >= 0; match = findMatch(compiled, match + 1, to)) matches.push(match);
        }
        cursor = to;
        const next = apply({ cursor, matches: Uint32Array.from(matches), done: cursor >= unit.end });
        if (next === null) return;
        if (next !== 'continue') {
          unit = next;
          cursor = next.start;
        }
        this.timer = setTimeout(step, 0);
        return;
      }
      for (;;) {
        const match = findMatch(compiled, cursor, to);
        cursor = match < 0 ? to : match + 1;
        const next = apply(match < 0 ? { cursor, done: cursor >= unit.end } : { cursor, match });
        if (next === null) return;
        if (next !== 'continue') {
          unit = next;
          cursor = next.start;
          break;
        }
        if (match < 0) break;
      }
      this.timer = setTimeout(step, 0);
    };
    this.timer = setTimeout(step, 0);
  }
}

function rangeUnits(ranges: readonly SeedRange[], chunk: number): Unit[] {
  const units: Unit[] = [];
  for (const range of ranges) {
    for (let start = range.start; start < range.end; start += chunk) units.push({ start, end: Math.min(range.end, start + chunk) });
  }
  return units;
}

/** Packs candidate lists into fresh arrays of up to `size` seeds. */
function candidateUnits(arrays: readonly Uint32Array[], size: number): Unit[] {
  let left = arrays.reduce((sum, array) => sum + array.length, 0);
  const units: Unit[] = [];
  let chunk: Uint32Array | null = null;
  let fill = 0;
  for (const array of arrays) {
    for (let offset = 0; offset < array.length;) {
      if (!chunk) {
        chunk = new Uint32Array(Math.min(size, left));
        fill = 0;
      }
      const count = Math.min(chunk.length - fill, array.length - offset);
      chunk.set(array.subarray(offset, offset + count), fill);
      fill += count;
      offset += count;
      left -= count;
      if (fill === chunk.length) {
        units.push({ start: 0, end: chunk.length, seeds: chunk });
        chunk = null;
      }
    }
  }
  return units;
}
