import type { Recipe } from '@qook/shared';

// The deal screen's reveal gate for card 1. Pure (every side effect injected) so
// it stays bun-testable with no RN/Expo imports.

type ArtFields = Pick<Recipe, 'heroImageUrl' | 'imageStatus' | 'blurhash'>;

export function hasFirstArt(r: ArtFields | null | undefined): boolean {
  return !!r && (r.imageStatus === 'ready' || !!r.heroImageUrl);
}

export interface FirstArtDeps<T extends ArtFields> {
  getRecipe: (id: string) => Promise<T | null>;
  // Seed the shared ['recipe', id] query cache with the ready row.
  prime: (id: string, recipe: T) => void;
  // Pull the image bytes into expo-image's cache; may resolve false or reject.
  prefetch: (url: string) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  timeoutMs: number;
  pollMs: number;
}

// Polls until card 1 reports art, then primes the query cache and prefetches the
// image bytes, so the deck mounts card 1 with its art already on device. The
// prefetch only gets whatever is left of timeoutMs, so the whole gate never runs
// past it. Returns the ready row, or null on timeout (deck shows the monogram).
export async function waitForFirstArt<T extends ArtFields>(
  id: string,
  deps: FirstArtDeps<T>,
): Promise<T | null> {
  const start = deps.now();
  while (deps.now() - start < deps.timeoutMs) {
    const r = await deps.getRecipe(id).catch(() => null);
    if (r && hasFirstArt(r)) {
      deps.prime(id, r);
      const remaining = deps.timeoutMs - (deps.now() - start);
      if (r.heroImageUrl && remaining > 0) {
        await Promise.race([
          deps.prefetch(r.heroImageUrl).catch(() => false),
          deps.sleep(remaining),
        ]);
      }
      return r;
    }
    await deps.sleep(deps.pollMs);
  }
  return null;
}

// Copy only the art fields of the fetched row onto the dealt proposal snapshot,
// so card 1's useRecipeArt sees art already present and skips its mount fetch.
export function withFirstArt<T extends ArtFields>(proposal: T, art: ArtFields): T {
  return {
    ...proposal,
    heroImageUrl: art.heroImageUrl ?? proposal.heroImageUrl,
    imageStatus: art.imageStatus,
    blurhash: art.blurhash ?? proposal.blurhash,
  };
}
