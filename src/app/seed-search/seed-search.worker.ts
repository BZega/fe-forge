/// <reference lib="webworker" />

import { CompiledSearch, findMatch, matchesSeed } from '../models/seed-search';
import type { SeedScanRequest, SeedScanUpdate } from './seed-search-runner';

/** Seeds checked between progress reports; small enough for smooth progress, large enough to stay fast. */
const BATCH = 1 << 20;
/** Candidates re-checked between progress reports. */
const CANDIDATE_BATCH = 1 << 16;

addEventListener('message', ({ data }: MessageEvent<SeedScanRequest>) => {
  const compiled: CompiledSearch = data.compiled;
  if ('candidates' in data) {
    const seeds = data.candidates;
    let cursor = 0;
    do {
      const to = Math.min(seeds.length, cursor + CANDIDATE_BATCH);
      const found: number[] = [];
      for (; cursor < to; cursor++) if (matchesSeed(compiled, seeds[cursor])) found.push(seeds[cursor]);
      const matches = Uint32Array.from(found);
      postMessage({ cursor, matches, done: cursor >= seeds.length } satisfies SeedScanUpdate, [matches.buffer]);
    } while (cursor < seeds.length);
    return;
  }
  let cursor = data.start;
  while (cursor < data.end) {
    const to = Math.min(data.end, cursor + BATCH);
    if (data.batchMatches) {
      const found: number[] = [];
      for (let match = findMatch(compiled, cursor, to); match >= 0; match = findMatch(compiled, match + 1, to)) {
        found.push(match);
      }
      cursor = to;
      const matches = Uint32Array.from(found);
      postMessage({ cursor, matches, done: cursor >= data.end } satisfies SeedScanUpdate, [matches.buffer]);
      continue;
    }
    const match = findMatch(compiled, cursor, to);
    if (match >= 0) {
      cursor = match + 1;
      postMessage({ cursor, match } satisfies SeedScanUpdate);
    } else {
      cursor = to;
      if (cursor < data.end) postMessage({ cursor } satisfies SeedScanUpdate);
    }
  }
  if (!data.batchMatches) postMessage({ cursor: data.end, done: true } satisfies SeedScanUpdate);
});
