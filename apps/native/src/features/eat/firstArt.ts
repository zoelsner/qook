import type { Recipe } from '@qook/shared';

// The deal screen's reveal gate for card 1. Pure (every side effect injected) so
// it stays bun-testable with no RN/Expo imports.

type ArtFields = Pick<Recipe, 'heroImageUrl' | 'imageStatus' | 'blurhash' | 'localImageKey'>;

// Matches recipeArtState.isRecipeArtMissing: a dish has renderable art iff it
// has either a remote hero URL or a bundled local seed key.
export function hasFirstArt(r: ArtFields | null | undefined): boolean {
  return !!r && (!!r.heroImageUrl || !!r.localImageKey);
}

export interface FirstArtDeps<T extends ArtFields> {
  getRecipe: (id: string) => Promise<T | null>;
  // Pull the image bytes into expo-image's cache; may resolve false or reject.
  prefetch: (url: string) => Promise<unknown>;
  // Cancellable timer (setTimeout + clearTimeout in prod) so winning races
  // never leave dangling timers behind.
  schedule: (ms: number, cb: () => void) => () => void;
  now: () => number;
  timeoutMs: number;
  pollMs: number;
}

const TIMEOUT = Symbol('timeout');

function waitMs(ms: number, schedule: FirstArtDeps<ArtFields>['schedule']): Promise<void> {
  return new Promise((resolve) => {
    schedule(ms, resolve);
  });
}

function raceWithBudget<R>(
  work: Promise<R>,
  ms: number,
  schedule: FirstArtDeps<ArtFields>['schedule'],
): Promise<R | typeof TIMEOUT> {
  return new Promise((resolve) => {
    let settled = false;
    const cancel = schedule(ms, () => {
      if (settled) return;
      settled = true;
      resolve(TIMEOUT);
    });
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        cancel();
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        cancel();
        resolve(TIMEOUT);
      },
    );
  });
}

// Polls until card 1 reports renderable art (or terminal failure), then
// prefetches remote bytes into expo-image's cache. One shared deadline caps
// getRecipe reads, poll delays, and prefetch so the gate never exceeds
// timeoutMs or hangs on a stalled read. Cache priming stays in the caller after
// staleness/cancellation guards.
export async function waitForFirstArt<T extends ArtFields>(
  id: string,
  deps: FirstArtDeps<T>,
): Promise<T | null> {
  const deadline = deps.now() + deps.timeoutMs;
  while (true) {
    const remainingForRead = deadline - deps.now();
    if (remainingForRead <= 0) return null;

    const readResult = await raceWithBudget(
      deps.getRecipe(id).catch(() => null),
      remainingForRead,
      deps.schedule,
    );
    if (readResult === TIMEOUT) return null;

    const r = readResult;
    if (r && hasFirstArt(r)) {
      const remainingForPrefetch = deadline - deps.now();
      if (r.heroImageUrl && remainingForPrefetch > 0) {
        await raceWithBudget(
          deps.prefetch(r.heroImageUrl).catch(() => false),
          remainingForPrefetch,
          deps.schedule,
        );
      }
      return r;
    }

    if (r && r.imageStatus === 'failed') {
      return r;
    }

    const remainingForPoll = deadline - deps.now();
    if (remainingForPoll <= 0) return null;
    await waitMs(Math.min(deps.pollMs, remainingForPoll), deps.schedule);
  }
}

// Copy only the art fields of the fetched row onto the dealt proposal snapshot,
// so card 1's useRecipeArt sees art already present and skips its mount fetch.
export function withFirstArt<T extends ArtFields>(proposal: T, art: ArtFields): T {
  return {
    ...proposal,
    heroImageUrl: art.heroImageUrl ?? proposal.heroImageUrl,
    localImageKey: art.localImageKey ?? proposal.localImageKey,
    imageStatus: art.imageStatus,
    blurhash: art.blurhash ?? proposal.blurhash,
  };
}
