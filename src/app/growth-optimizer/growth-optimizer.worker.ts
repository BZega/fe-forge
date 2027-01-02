/// <reference lib="webworker" />

import { GrowthSearch, OptimizerRequest } from '../models/growth-optimizer';
import type { OptimizerMessage } from './growth-optimizer-runner';

addEventListener('message', ({ data }: MessageEvent<OptimizerRequest>) => {
  try {
    const search = new GrowthSearch(data);
    while (search.step()) {
      postMessage({ kind: 'progress', progress: search.progress, level: search.level, evaluated: search.evaluated } satisfies OptimizerMessage);
    }
    postMessage({ kind: 'result', result: search.result() } satisfies OptimizerMessage);
  } catch (error) {
    postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) } satisfies OptimizerMessage);
  }
});
