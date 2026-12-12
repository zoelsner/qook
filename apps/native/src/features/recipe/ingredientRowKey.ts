import type { Ingredient, IngredientGroup } from '@qook/shared';

// One key per ingredient row, shared by Recipe Detail and Cooking Mode so a
// check-off in either place is the same persisted cook-session entry.
export function rowKeyFor(group: IngredientGroup, ing: Ingredient, gIdx: number, iIdx: number): string {
  return `${group.role}-${gIdx}-${iIdx}-${ing.item}`;
}
