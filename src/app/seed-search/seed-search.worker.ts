/// <reference lib="webworker" />

import { CompiledSearch, findMatch } from '../models/seed-search';
import type { SeedScanRequest, SeedScanUpdate } from './seed-search-runner';

/** Seeds checked between progress reports; small enough for smooth progress, large enough to stay fast. */
const BATCH = 1 << 20;

addEventListener('message', ({ data }: MessageEvent<SeedScanRequest>) => {
  const compiled: CompiledSearch = data.compiled;
  let cursor = data.start;
  while (cursor < data.end) {
    const to = Math.min(data.end, cursor + BATCH);
    const match = findMatch(compiled, cursor, to);
    if (match >= 0) {
      cursor = match + 1;
      postMessage({ cursor, match } satisfies SeedScanUpdate);
    } else {
      cursor = to;
      if (cursor < data.end) postMessage({ cursor } satisfies SeedScanUpdate);
    }
  }
  postMessage({ cursor: data.end, done: true } satisfies SeedScanUpdate);
});
