import type { Recipe } from '@qook/shared';
import type { DayPlan } from './weekPlan';
import { recipeForServings } from '../lib/scaleQuantity';

export function selectDayRecipe(
  day: DayPlan | undefined,
  recipes: Recipe[],
  pickIndex: number,
  servings?: number,
): DayPlan {
  const previous = day?.recipes?.[day.pickIndex ?? 0];
  const next = recipes[pickIndex];
  const explicit = servings != null && Number.isFinite(servings) && servings > 0;
  const samePick = previous?.id === next?.id;
  return {
    ...day,
    recipes,
    pickIndex,
    servings: explicit ? servings : samePick ? day?.servings : undefined,
    cookedAt: samePick ? day?.cookedAt : undefined,
  };
}

// Persist the portion choice on the selected day; keep cached recipes at their
// original quantities so background fills and repeated selection cannot scale twice.
export function activePickFor(day: DayPlan | undefined): Recipe | null {
  const pick = day?.recipes?.[day.pickIndex ?? 0];
  return pick ? recipeForServings(pick, day?.servings ?? pick.servings) : null;
}

export function selectedDayServings(day: DayPlan | undefined, recipeId: string): number | undefined {
  const pick = day?.recipes?.[day.pickIndex ?? 0];
  return pick?.id === recipeId ? day?.servings ?? pick.servings : undefined;
}

// Swap only means something when the day holds a second, different dish —
// cycling a one-recipe day (or duplicate snapshots of one dish) is a no-op.
export function canSwapPick(day: DayPlan | undefined): boolean {
  return new Set(day?.recipes?.map((recipe) => recipe.id) ?? []).size >= 2;
}

// Next index holding a different dish than the current pick, wrapping around.
export function nextDistinctPickIndex(day: DayPlan | undefined): number | null {
  const recipes = day?.recipes ?? [];
  const current = day?.pickIndex ?? 0;
  const currentId = recipes[current]?.id;
  for (let step = 1; step < recipes.length; step += 1) {
    const idx = (current + step) % recipes.length;
    if (recipes[idx].id !== currentId) return idx;
  }
  return null;
}
