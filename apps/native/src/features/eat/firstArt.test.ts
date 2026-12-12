import { describe, expect, test } from 'bun:test';
import { hasFirstArt, waitForFirstArt, withFirstArt, type FirstArtDeps } from './firstArt';

type Row = {
  id: string;
  title: string;
  heroImageUrl?: string;
  localImageKey?: string;
  imageStatus: 'pending' | 'generating' | 'ready' | 'failed';
  blurhash?: string;
};

const URL = 'https://example.test/art.png';

// Deterministic cancellable fake clock: timers fire on a macrotask only if not
// cancelled first, so winning races cancel their timeout without advancing t.
function harness(rows: (Row | null | Error)[], prefetch: (url: string) => Promise<unknown>) {
  let t = 0;
  const calls = { fetched: 0, prefetched: [] as string[], firedDelays: [] as number[], activeTimers: 0 };
  const deps: FirstArtDeps<Row> = {
    getRecipe: async () => {
      const next = rows[Math.min(calls.fetched++, rows.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
    prefetch: (url) => {
      calls.prefetched.push(url);
      return prefetch(url);
    },
    schedule: (ms, cb) => {
      let cancelled = false;
      calls.activeTimers++;
      const handle = setTimeout(() => {
        if (cancelled) return;
        calls.activeTimers--;
        calls.firedDelays.push(ms);
        t += ms;
        cb();
      }, 0);
      return () => {
        if (cancelled) return;
        cancelled = true;
        calls.activeTimers--;
        clearTimeout(handle);
      };
    },
    now: () => t,
    timeoutMs: 10000,
    pollMs: 1200,
  };
  return { deps, calls, now: () => t, advance: (ms: number) => (t += ms) };
}

const pending: Row = { id: 'r1', title: 'Soup', imageStatus: 'generating' };
const ready: Row = { id: 'r1', title: 'Soup', imageStatus: 'ready', heroImageUrl: URL, blurhash: 'LKO2' };

describe('hasFirstArt', () => {
  test('a hero URL or localImageKey counts as art regardless of status', () => {
    expect(hasFirstArt(ready)).toBe(true);
    expect(hasFirstArt({ imageStatus: 'pending', heroImageUrl: URL })).toBe(true);
    expect(hasFirstArt({ imageStatus: 'pending', localImageKey: 'miso-salmon' })).toBe(true);
  });
  test('rows without any image source do not count as art', () => {
    expect(hasFirstArt(pending)).toBe(false);
    expect(hasFirstArt({ imageStatus: 'ready' })).toBe(false);
    expect(hasFirstArt({ imageStatus: 'failed' })).toBe(false);
    expect(hasFirstArt(null)).toBe(false);
  });
});

describe('waitForFirstArt', () => {
  test('polls until ready, then prefetches the bytes once within budget', async () => {
    const h = harness([pending, pending, ready], async () => true);
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual(ready);
    expect(h.calls.fetched).toBe(3);
    expect(h.calls.prefetched).toEqual([URL]);
    expect(h.calls.firedDelays).toEqual([1200, 1200]);
    expect(h.now()).toBe(2400);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('returns immediately for localImageKey without prefetching remote URL', async () => {
    const localRow: Row = { id: 'r1', title: 'Soup', imageStatus: 'pending', localImageKey: 'miso-salmon' };
    const h = harness([localRow], async () => true);
    expect(await waitForFirstArt('r1', h.deps)).toEqual(localRow);
    expect(h.calls.fetched).toBe(1);
    expect(h.calls.prefetched).toEqual([]);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('exits immediately on terminal image failure without polling or prefetching', async () => {
    const failed: Row = { id: 'r1', title: 'Soup', imageStatus: 'failed' };
    const h = harness([pending, failed], async () => true);
    expect(await waitForFirstArt('r1', h.deps)).toEqual(failed);
    expect(h.calls.fetched).toBe(2);
    expect(h.calls.prefetched).toEqual([]);
    expect(h.now()).toBe(1200);
    expect(h.calls.activeTimers).toBe(0);

    const failedWithUrl: Row = { id: 'r1', title: 'Soup', imageStatus: 'failed', heroImageUrl: URL };
    const h2 = harness([failedWithUrl], () => new Promise(() => {}));
    expect(await waitForFirstArt('r1', h2.deps)).toEqual(failedWithUrl);
    expect(h2.calls.fetched).toBe(1);
    expect(h2.calls.prefetched).toEqual([]);
    expect(h2.now()).toBe(0);
    expect(h2.calls.activeTimers).toBe(0);
  });

  test('a failed or rejected prefetch still reveals with the row', async () => {
    const h1 = harness([ready], async () => false);
    expect(await waitForFirstArt('r1', h1.deps)).toEqual(ready);
    const h2 = harness([ready], () => Promise.reject(new Error('offline')));
    expect(await waitForFirstArt('r1', h2.deps)).toEqual(ready);
    expect(h1.calls.activeTimers).toBe(0);
    expect(h2.calls.activeTimers).toBe(0);
  });

  test('a hung getRecipe is capped at the 10s deadline', async () => {
    const h = harness([pending], async () => true);
    h.deps.getRecipe = () => new Promise(() => {});
    expect(await waitForFirstArt('r1', h.deps)).toBe(null);
    expect(h.now()).toBe(10000);
    expect(h.calls.firedDelays).toEqual([10000]);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('a hung prefetch is capped at what is left of the 10s deadline', async () => {
    const h = harness([pending, ready], () => new Promise(() => {}));
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual(ready);
    expect(h.now()).toBe(10000);
    expect(h.calls.firedDelays).toEqual([1200, 8800]);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('no prefetch when the budget is already spent', async () => {
    const h1 = harness([ready], async () => true);
    h1.deps.getRecipe = async () => {
      h1.advance(10000);
      return ready;
    };
    expect(await waitForFirstArt('r1', h1.deps)).toEqual(ready);
    expect(h1.calls.prefetched).toEqual([]);
    expect(h1.calls.activeTimers).toBe(0);
  });

  test('timeout never overshoots 10000ms (last poll delay is clamped to 400ms)', async () => {
    const h = harness([new Error('net'), pending], async () => true);
    expect(await waitForFirstArt('r1', h.deps)).toBe(null);
    expect(h.calls.prefetched).toEqual([]);
    expect(h.now()).toBe(10000);
    expect(h.calls.firedDelays).toEqual([1200, 1200, 1200, 1200, 1200, 1200, 1200, 1200, 400]);
    expect(h.calls.fetched).toBe(9);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('direct requestImage ready skips getRecipe polling completely and prefetches versioned URL', async () => {
    const h = harness([pending], async () => true);
    h.deps.requestImage = async () => {
      h.advance(3800);
      return { status: 'ready', heroImageUrl: URL };
    };
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual({ imageStatus: 'ready', heroImageUrl: URL });
    expect(h.calls.fetched).toBe(0);
    expect(h.calls.prefetched).toEqual([URL]);
    expect(h.now()).toBe(3800);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('direct requestImage failed exits immediately without polling', async () => {
    const h = harness([pending], async () => true);
    h.deps.requestImage = async () => ({ status: 'failed' });
    expect(await waitForFirstArt('r1', h.deps)).toEqual({ imageStatus: 'failed' });
    expect(h.calls.fetched).toBe(0);
    expect(h.calls.prefetched).toEqual([]);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('direct requestImage generating falls back to bounded getRecipe polling within shared budget', async () => {
    const h = harness([pending, ready], async () => true);
    h.deps.requestImage = async () => {
      h.advance(500);
      return { status: 'generating' };
    };
    const r = await waitForFirstArt('r1', h.deps);
    expect(r).toEqual(ready);
    expect(h.calls.fetched).toBe(2);
    expect(h.calls.prefetched).toEqual([URL]);
    expect(h.now()).toBe(1700);
    expect(h.calls.activeTimers).toBe(0);
  });

  test('hung requestImage is capped at the 10s deadline with no dangling timers', async () => {
    const h = harness([pending], async () => true);
    h.deps.requestImage = () => new Promise(() => {});
    expect(await waitForFirstArt('r1', h.deps)).toBe(null);
    expect(h.calls.fetched).toBe(0);
    expect(h.now()).toBe(10000);
    expect(h.calls.activeTimers).toBe(0);
  });
});

describe('withFirstArt', () => {
  test('copies only art fields (including localImageKey) onto the snapshot', () => {
    const snap = { ...pending, title: 'Dealt title', extra: 'kept' };
    const out = withFirstArt(snap, {
      ...ready,
      localImageKey: 'miso-salmon',
      title: 'Fetched title',
    } as Row);
    expect(out).toEqual({
      ...snap,
      heroImageUrl: URL,
      localImageKey: 'miso-salmon',
      imageStatus: 'ready',
      blurhash: 'LKO2',
    });
    expect(out.title).toBe('Dealt title');
  });

  test('keeps snapshot URL, localImageKey, and blurhash when the row has none', () => {
    const snap: Row = { ...pending, heroImageUrl: URL, localImageKey: 'miso-salmon', blurhash: 'B' };
    const out = withFirstArt(snap, { imageStatus: 'ready' });
    expect(out.heroImageUrl).toBe(URL);
    expect(out.localImageKey).toBe('miso-salmon');
    expect(out.blurhash).toBe('B');
    expect(out.imageStatus).toBe('ready');
  });
});
