import { buildMealImageUrl } from './recipeImageUrl';

export type RecipeImageResult =
  | { status: 'ready'; heroImageUrl: string }
  | { status: 'generating' }
  | { status: 'failed' };

export type GenerateImagePayload = {
  ok?: boolean;
  skipped?: boolean;
  status?: 'ready' | 'generating' | 'failed';
  path?: string | null;
  imageUpdatedAt?: string | null;
};

export interface RecipeImageCoordinatorDeps {
  mealImagesBase: string;
  markRequested: (id: string) => void;
  unmarkRequested: (id: string) => void;
  invokeGenerateImage: (id: string) => Promise<GenerateImagePayload | null>;
  onReady: (id: string, heroImageUrl: string) => void;
}

// Account-epoch-scoped shared in-flight promise map for `generate-image`.
// Loading, Deck, Tonight, and RecipeDetail all share one Edge invocation per
// recipeId, and every completed image immediately triggers `onReady` (bytes
// prefetch + cache/deck art merge) so Cards 1–5 all warm before mount.
export function createRecipeImageCoordinator(deps: RecipeImageCoordinatorDeps) {
  let epoch = 0;
  const inFlight = new Map<string, Promise<RecipeImageResult>>();

  const clear = () => {
    epoch++;
    inFlight.clear();
  };

  const request = (recipeId: string): Promise<RecipeImageResult> => {
    const existing = inFlight.get(recipeId);
    if (existing) return existing;

    const myEpoch = epoch;
    deps.markRequested(recipeId);

    let promise: Promise<RecipeImageResult> | undefined;
    promise = (async () => {
      try {
        const data = await deps.invokeGenerateImage(recipeId);
        if (myEpoch !== epoch) return { status: 'failed' };
        if (!data || data.ok === false) {
          deps.unmarkRequested(recipeId);
          return { status: 'failed' };
        }

        const heroImageUrl = buildMealImageUrl(
          deps.mealImagesBase,
          data.path,
          data.imageUpdatedAt,
        );
        if (heroImageUrl) {
          deps.onReady(recipeId, heroImageUrl);
          return { status: 'ready', heroImageUrl };
        }

        if (data.status === 'generating' || data.skipped) {
          // Another worker holds the claim — keep marked so bounded polling can observe it.
          return { status: 'generating' };
        }

        deps.unmarkRequested(recipeId);
        return { status: 'failed' };
      } catch {
        if (myEpoch === epoch) deps.unmarkRequested(recipeId);
        return { status: 'failed' };
      } finally {
        if (inFlight.get(recipeId) === promise) {
          inFlight.delete(recipeId);
        }
      }
    })();

    inFlight.set(recipeId, promise);
    return promise;
  };

  return { request, clear };
}

const clearCallbacks = new Set<() => void>();

export function registerRecipeImageClear(fn: () => void): () => void {
  clearCallbacks.add(fn);
  return () => {
    clearCallbacks.delete(fn);
  };
}

export function clearActiveRecipeImageRequests(): void {
  for (const fn of clearCallbacks) fn();
}
