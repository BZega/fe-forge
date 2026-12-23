import { CompiledSearch, findMatch } from '../models/seed-search';

/** Seeds [start, end). */
export interface SeedRange {
  start: number;
  end: number;
}

/** Asks a worker to check every seed in [start, end). */
export interface SeedScanRequest {
  compiled: CompiledSearch;
  start: number;
  end: number;
}

/** Every seed below `cursor` has been checked; `match` is set when the seed at `cursor - 1` matched. */
export interface SeedScanUpdate {
  cursor: number;
  match?: number;
  done?: boolean;
}

export interface SeedScanHandlers {
  /** A matching seed. Return true to stop the scan. */
  match(seed: number): boolean;
  /** The seeds still unchecked, after each update. */
  progress(remaining: SeedRange[]): void;
  /** The scan ended: `remaining` is empty when every seed was checked, or holds the unchecked seeds after a stop. */
  finished(remaining: SeedRange[]): void;
}

export interface SeedScanOptions {
  workers?: number;
  /** Seeds per work unit handed to a worker. */
  chunk?: number;
  /** Seeds per main-thread slice when workers are unavailable. */
  sliceSize?: number;
}

/** Seeds per work unit: about two seconds for one thread. */
export const SCAN_CHUNK = 1 << 24;

type WorkerFactory = () => Worker;
type Step = SeedRange | 'continue' | null;

const defaultWorker: WorkerFactory = () => new Worker(new URL('./seed-search.worker', import.meta.url), { type: 'module' });

/** Counts the seeds in a list of ranges. */
export function rangeSize(ranges: readonly SeedRange[]): number {
  return ranges.reduce((sum, range) => sum + range.end - range.start, 0);
}

/**
 * Scans seed ranges across a pool of Web Workers so the page stays responsive. A scan can stop at any match and
 * reports exactly which seeds remain unchecked, so a later scan resumes where it left off. Without Worker
 * support it scans in short main-thread slices.
 */
export class SeedSearchRunner {
  private workers: Worker[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private remaining: (() => SeedRange[]) | null = null;

  constructor(private readonly createWorker: WorkerFactory | null = typeof Worker === 'undefined' ? null : defaultWorker) {}

  get running(): boolean {
    return this.remaining !== null;
  }

  scan(compiled: CompiledSearch, ranges: readonly SeedRange[], handlers: SeedScanHandlers, options: SeedScanOptions = {}): void {
    this.cancel();
    const chunk = Math.max(1, options.chunk ?? SCAN_CHUNK);
    const queue: SeedRange[] = [];
    for (const range of ranges) {
      for (let start = range.start; start < range.end; start += chunk) queue.push({ start, end: Math.min(range.end, start + chunk) });
    }
    const inflight = new Map<object, { cursor: number; end: number }>();
    const remaining = () => [
      ...[...inflight.values()].filter((range) => range.cursor < range.end).map((range) => ({ start: range.cursor, end: range.end })),
      ...queue,
    ];
    const end = () => {
      const left = remaining();
      this.stop();
      handlers.finished(left);
    };
    /** Applies one update: the next range for this scanner, 'continue' within the current one, or null when finished. */
    const apply = (key: object, update: SeedScanUpdate): Step => {
      const range = inflight.get(key);
      if (!range || this.remaining !== remaining) return null;
      range.cursor = update.cursor;
      if (update.match !== undefined && handlers.match(update.match)) {
        end();
        return null;
      }
      if (!update.done) {
        handlers.progress(remaining());
        return 'continue';
      }
      inflight.delete(key);
      const next = queue.shift();
      if (next) {
        inflight.set(key, { cursor: next.start, end: next.end });
        handlers.progress(remaining());
        return next;
      }
      if (inflight.size === 0) end();
      return null;
    };
    const take = (key: object): SeedRange => {
      const next = queue.shift()!;
      inflight.set(key, { cursor: next.start, end: next.end });
      return next;
    };

    this.remaining = remaining;
    if (queue.length === 0) {
      end();
      return;
    }
    if (!this.createWorker) {
      const key = {};
      this.runOnMainThread(compiled, take(key), (update) => apply(key, update), options.sliceSize ?? 1 << 16);
      return;
    }
    const pool = Math.min(queue.length, Math.max(1, Math.min(options.workers ?? Math.max(1, (navigator.hardwareConcurrency || 2) - 1), 8)));
    for (let index = 0; index < pool; index++) {
      const worker = this.createWorker();
      this.workers.push(worker);
      worker.onmessage = ({ data }: MessageEvent<SeedScanUpdate>) => {
        const next = apply(worker, data);
        if (next === 'continue') return;
        if (next) {
          worker.postMessage({ compiled, ...next } satisfies SeedScanRequest);
        } else {
          worker.terminate();
        }
      };
      worker.postMessage({ compiled, ...take(worker) } satisfies SeedScanRequest);
    }
  }

  /** Stops the scan without reporting and returns the seeds it had not checked (empty when idle). */
  cancel(): SeedRange[] {
    const left = this.remaining?.() ?? [];
    this.stop();
    return left;
  }

  private stop(): void {
    this.remaining = null;
    this.workers.forEach((worker) => worker.terminate());
    this.workers = [];
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private runOnMainThread(compiled: CompiledSearch, first: SeedRange, apply: (update: SeedScanUpdate) => Step, slice: number): void {
    let range = first;
    let cursor = first.start;
    const step = () => {
      this.timer = null;
      const to = Math.min(range.end, cursor + slice);
      for (;;) {
        const match = findMatch(compiled, cursor, to);
        cursor = match < 0 ? to : match + 1;
        const next = apply(match < 0 ? { cursor, done: cursor >= range.end } : { cursor, match });
        if (next === null) return;
        if (next !== 'continue') {
          range = next;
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
