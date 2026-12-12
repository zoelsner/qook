import { describe, expect, test } from 'bun:test';
import { buildMealImageUrl } from './recipeImageUrl';
import {
  clearActiveRecipeImageRequests,
  createRecipeImageCoordinator,
  registerRecipeImageClear,
  type GenerateImagePayload,
} from './recipeImageRequests';

const BASE = 'https://example.supabase.co/storage/v1/object/public/meal-images';

describe('buildMealImageUrl', () => {
  test('builds the exact ?v= timestamp URL matching dbRowToRecipe', () => {
    const iso = '2026-12-11T19:05:53.526Z';
    expect(buildMealImageUrl(BASE, 'abc.jpg', iso)).toBe(
      `${BASE}/abc.jpg?v=${Date.parse(iso)}`,
    );
  });

  test('omits ?v= when imageUpdatedAt is missing or invalid', () => {
    expect(buildMealImageUrl(BASE, 'abc.jpg', null)).toBe(`${BASE}/abc.jpg`);
    expect(buildMealImageUrl(BASE, 'abc.jpg', 'not-a-date')).toBe(`${BASE}/abc.jpg`);
    expect(buildMealImageUrl(BASE, null, null)).toBeUndefined();
  });
});

describe('createRecipeImageCoordinator', () => {
  test('shares one in-flight promise across callers and notifies onReady with versioned URL', async () => {
    let invokes = 0;
    let resolveInvoke!: (v: GenerateImagePayload) => void;
    const marked: string[] = [];
    const unmarked: string[] = [];
    const readyEvents: [string, string][] = [];

    const coord = createRecipeImageCoordinator({
      mealImagesBase: BASE,
      markRequested: (id) => marked.push(id),
      unmarkRequested: (id) => unmarked.push(id),
      invokeGenerateImage: () => {
        invokes++;
        return new Promise((r) => {
          resolveInvoke = r;
        });
      },
      onReady: (id, url) => readyEvents.push([id, url]),
    });

    const p1 = coord.request('r1');
    const p2 = coord.request('r1');
    expect(p1).toBe(p2);
    expect(invokes).toBe(1);
    expect(marked).toEqual(['r1']);

    const iso = '2026-12-11T19:05:53.526Z';
    resolveInvoke({ ok: true, status: 'ready', path: 'r1.jpg', imageUpdatedAt: iso });
    const [res1, res2] = await Promise.all([p1, p2]);
    const expectedUrl = `${BASE}/r1.jpg?v=${Date.parse(iso)}`;

    expect(res1).toEqual({ status: 'ready', heroImageUrl: expectedUrl });
    expect(res2).toEqual(res1);
    expect(readyEvents).toEqual([['r1', expectedUrl]]);
    expect(unmarked).toEqual([]);
  });

  test('reports generating and keeps mark when another worker holds the claim', async () => {
    const unmarked: string[] = [];
    const readyEvents: [string, string][] = [];
    const coord = createRecipeImageCoordinator({
      mealImagesBase: BASE,
      markRequested: () => {},
      unmarkRequested: (id) => unmarked.push(id),
      invokeGenerateImage: async () => ({ ok: true, skipped: true, status: 'generating' }),
      onReady: (id, url) => readyEvents.push([id, url]),
    });

    expect(await coord.request('r2')).toEqual({ status: 'generating' });
    expect(unmarked).toEqual([]);
    expect(readyEvents).toEqual([]);
  });

  test('unmarks and allows retry on failure', async () => {
    let attempt = 0;
    const unmarked: string[] = [];
    const coord = createRecipeImageCoordinator({
      mealImagesBase: BASE,
      markRequested: () => {},
      unmarkRequested: (id) => unmarked.push(id),
      invokeGenerateImage: async () => {
        attempt++;
        if (attempt === 1) throw new Error('network');
        return { ok: true, status: 'ready', path: 'r3.jpg', imageUpdatedAt: '2026-12-11T19:05:53.526Z' };
      },
      onReady: () => {},
    });

    expect(await coord.request('r3')).toEqual({ status: 'failed' });
    expect(unmarked).toEqual(['r3']);
    const retry = await coord.request('r3');
    expect(retry.status).toBe('ready');
    expect(attempt).toBe(2);
  });

  test('clear() suppresses late onReady writes after sign-out / account switch', async () => {
    let resolveInvoke!: (v: GenerateImagePayload) => void;
    const readyEvents: [string, string][] = [];
    const coord = createRecipeImageCoordinator({
      mealImagesBase: BASE,
      markRequested: () => {},
      unmarkRequested: () => {},
      invokeGenerateImage: () => new Promise((r) => { resolveInvoke = r; }),
      onReady: (id, url) => readyEvents.push([id, url]),
    });

    const unregister = registerRecipeImageClear(coord.clear);
    try {
      const p = coord.request('r4');
      clearActiveRecipeImageRequests();
      resolveInvoke({ ok: true, status: 'ready', path: 'r4.jpg', imageUpdatedAt: '2026-12-11T19:05:53.526Z' });
      expect(await p).toEqual({ status: 'failed' });
      expect(readyEvents).toEqual([]);
    } finally {
      unregister();
    }
  });
});
