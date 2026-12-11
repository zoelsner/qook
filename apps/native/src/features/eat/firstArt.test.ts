import { describe, expect, test } from 'bun:test';
import { hasFirstArt, waitForFirstArt, withFirstArt, type FirstArtDeps } from './firstArt';

type Row = {
  id: string;
  title: string;
  heroImageUrl?: string;
  imageStatus: 'pending' | 'generating' | 'ready' | 'failed';
  blurhash?: string;
};

const URL = 'https://example.test/art.png';

// Fake clock: sleep advances time instantly, so the gate's timing is exact.
function harness(rows: (Row | null | Error)[], prefetch: (url: string) => Promise<unknown>) {
  let t = 0;
  const calls = { fetched: 0, primed: [] as [string, Row][], prefetched: [] as string[], slept: [] as number[] };
  const deps: FirstArtDeps<Row> = {
    getRecipe: async () => {
      const next = rows[Math.min(calls.fetched++, rows.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
    prime: (id, r) => {
      calls.primed.push([id, r]);
    },
    prefetch: (url) => {
      calls.prefetched.push(url);
      return prefetch(url);
    },
    sleep: async (ms) => {
      calls.slept.push(ms);
      t += ms;
    },
    now: () => t,
    timeoutMs: 10000,
    pollMs: 1200,
  };
  return { deps, calls, advance: (ms: number) => (t += ms) };
}

const pending: Row = { id: 'r1', title: 'Soup', imageStatus: 'generating' };
const ready: Row = { id: 'r1', title: 'Soup', imageStatus: 'ready', heroImageUrl: URL, blurhash: 'LKO2' };

describe('hasFirstArt', () => {
  test('ready status or a hero URL counts as art', () => {
    expect(hasFirstArt(ready)).toBe(true);
    expect(hasFirstArt({ imageStatus: 'pending', heroImageUrl: URL })).toBe(true);
    expect(hasFirstArt({ imageStatus: 'ready' })).toBe(true);
  });
  test('in-flight, failed or absent rows do not', () => {
    expect(hasFirstArt(pending)).toBe(false);
    expect(hasFirstArt({ imageStatus: 'failed' })).toBe(false);
    expect(hasFirstArt(null)).toBe(false);
  });
});

describe('waitForFirstArt', () => {
  test('polls until ready, then primes the cache and prefetches the bytes once', async () => {
    const h = harness([pending, pending, ready], async () => true);
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual(ready);
    expect(h.calls.fetched).toBe(3);
    expect(h.calls.primed).toEqual([['r1', ready]]);
    expect(h.calls.prefetched).toEqual([URL]);
    // Two polls, then the prefetch race's cap: the remaining 10000 - 2400.
    expect(h.calls.slept).toEqual([1200, 1200, 7600]);
  });

  test('primes under the requested id', async () => {
    const h = harness([{ ...ready, id: 'redirected' }], async () => true);
    await waitForFirstArt('r1', h.deps);
    expect(h.calls.primed[0]?.[0]).toBe('r1');
  });

  test('a failed or rejected prefetch still reveals with the row', async () => {
    const h1 = harness([ready], async () => false);
    expect(await waitForFirstArt('r1', h1.deps)).toEqual(ready);
    const h2 = harness([ready], () => Promise.reject(new Error('offline')));
    expect(await waitForFirstArt('r1', h2.deps)).toEqual(ready);
  });

  test('a hung prefetch is capped at what is left of the budget', async () => {
    const h = harness([pending, ready], () => new Promise(() => {}));
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual(ready);
    // 1200 poll, then the race's sleep gets the remaining 10000 - 1200.
    expect(h.calls.slept).toEqual([1200, 8800]);
  });

  test('no prefetch when the budget is already spent or there is no URL', async () => {
    const h1 = harness([ready], async () => true);
    h1.deps.getRecipe = async () => {
      h1.advance(10000);
      return ready;
    };
    expect(await waitForFirstArt('r1', h1.deps)).toEqual(ready);
    expect(h1.calls.prefetched).toEqual([]);

    const h2 = harness([{ id: 'r1', title: 'Soup', imageStatus: 'ready' }], async () => true);
    expect((await waitForFirstArt('r1', h2.deps))?.imageStatus).toBe('ready');
    expect(h2.calls.prefetched).toEqual([]);
  });

  test('fetch errors keep polling; timeout returns null and primes nothing', async () => {
    const h = harness([new Error('net'), pending], async () => true);
    expect(await waitForFirstArt('r1', h.deps)).toBe(null);
    expect(h.calls.primed).toEqual([]);
    expect(h.calls.prefetched).toEqual([]);
    expect(h.calls.fetched).toBe(9);
  });
});

describe('withFirstArt', () => {
  test('copies only art fields onto the snapshot', () => {
    const snap = { ...pending, title: 'Dealt title', extra: 'kept' };
    const out = withFirstArt(snap, { ...ready, title: 'Fetched title' } as Row);
    expect(out).toEqual({
      ...snap,
      heroImageUrl: URL,
      imageStatus: 'ready',
      blurhash: 'LKO2',
    });
    expect(out.title).toBe('Dealt title');
  });

  test('keeps the snapshot URL and blurhash when the row has none', () => {
    const snap: Row = { ...pending, heroImageUrl: URL, blurhash: 'B' };
    const out = withFirstArt(snap, { imageStatus: 'ready' });
    expect(out.heroImageUrl).toBe(URL);
    expect(out.blurhash).toBe('B');
    expect(out.imageStatus).toBe('ready');
  });
});
