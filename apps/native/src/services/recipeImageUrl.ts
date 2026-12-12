// Single source of truth for building the cache-busted public storage URL for
// a generated meal image. Both `dbRowToRecipe` (from DB rows) and
// `requestRecipeImage` (from the `generate-image` Edge response) must produce
// identical URLs so `ExpoImage.prefetch` warms the exact cache key rendered by
// `FoodHeroImage`.
export function buildMealImageUrl(
  mealImagesBase: string,
  path: string | null | undefined,
  imageUpdatedAt?: string | null,
): string | undefined {
  if (!path) return undefined;
  const base = mealImagesBase.replace(/\/$/, '');
  const cleanPath = path.replace(/^\/+/, '');
  const parsed = imageUpdatedAt ? Date.parse(String(imageUpdatedAt)) : NaN;
  const version = Number.isNaN(parsed) ? '' : `?v=${parsed}`;
  return `${base}/${cleanPath}${version}`;
}
