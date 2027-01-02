import { GrowthSearch, OptimizerRequest, OptimizerResult } from '../models/growth-optimizer';

export interface OptimizerProgress {
  /** From 0 to 1. */
  progress: number;
  level: number;
  evaluated: number;
}

export type OptimizerMessage =
  | ({ kind: 'progress' } & OptimizerProgress)
  | { kind: 'result'; result: OptimizerResult }
  | { kind: 'error'; message: string };

export interface OptimizerHandlers {
  progress(progress: OptimizerProgress): void;
  finished(result: OptimizerResult): void;
  failed(message: string): void;
}

const defaultWorker = () => new Worker(new URL('./growth-optimizer.worker', import.meta.url), { type: 'module' });

/**
 * Runs one search at a time in a worker, or a level per task on the main thread without worker support. Each run has
 * its own worker, so nothing from a cancelled or replaced run can arrive later.
 */
export class GrowthOptimizerRunner {
  private stop: (() => void) | null = null;

  constructor(private readonly createWorker: (() => Worker) | null = typeof Worker === 'undefined' ? null : defaultWorker) {}

  get running(): boolean {
    return this.stop !== null;
  }

  run(request: OptimizerRequest, handlers: OptimizerHandlers): void {
    this.cancel();
    const end = () => this.cancel();
    if (this.createWorker) {
      const worker = this.createWorker();
      this.stop = () => {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      };
      worker.onmessage = ({ data }: MessageEvent<OptimizerMessage>) => {
        if (data.kind === 'progress') {
          handlers.progress(data);
          return;
        }
        end();
        if (data.kind === 'result') handlers.finished(data.result);
        else handlers.failed(data.message);
      };
      worker.onerror = (event) => {
        end();
        handlers.failed(event.message || 'The optimizer could not start.');
      };
      worker.postMessage(request);
      return;
    }

    let search: GrowthSearch | null = null;
    const step = () => {
      try {
        search ??= new GrowthSearch(request);
        if (search.step()) {
          timer = setTimeout(step, 0);
          handlers.progress({ progress: search.progress, level: search.level, evaluated: search.evaluated });
          return;
        }
        end();
        handlers.finished(search.result());
      } catch (error) {
        end();
        handlers.failed(error instanceof Error ? error.message : String(error));
      }
    };
    let timer = setTimeout(step, 0);
    this.stop = () => clearTimeout(timer);
  }

  cancel(): void {
    this.stop?.();
    this.stop = null;
  }
}
