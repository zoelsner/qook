import {
  categorizeIngredient,
  type GroceryCategory,
  type Recipe,
} from '@qook/shared';

import type { ISODate } from '../week/weekDates';
import type { DayPlan } from '../../stores/weekPlan';
import { activePickFor } from '../../stores/dayPlanSelection';
import { parseSimpleQuantity } from '../../lib/scaleQuantity';

export interface ShopItem {
  key: string;
  name: string;
  category: GroceryCategory;
  quantities: string[];   // distinct quantity strings, in insertion order
  quantityCounts: number[]; // occurrences of each `quantities` entry
  recipeCount: number;    // how many picks referenced this ingredient
  recipeTitles: string[]; // distinct recipe titles, in insertion order
  // "2 lb" instead of "1 lb + 1 lb" — set only when every occurrence has an
  // amount (structured parse, or a plain "4 cloves" quantity) and the units
  // agree up to singular/plural (no cross-unit conversion attempted).
  summedQuantity?: string;
}

/**
 * Aggregate ingredient lines across weekPlan picks for today-and-future.
 *
 * Shape notes:
 * - `Recipe.ingredients` is `IngredientGroup[]` with nested `items: Ingredient[]`.
 * - An `Ingredient` may have a `parsed` ParsedIngredient with canonicalKey + category.
 * - When `parsed` is missing, we fall back to lowercased `item` as the key and
 *   `'Other'` as the category.
 *
 * Sum parsed amounts only when units agree; otherwise preserve quantity text.
 *
 * Recipes staged by "Add all to list" are included without changing the
 * user's selected Tonight/Week meals. A staged recipe already present as an
 * active pick overrides its shopping quantities without adding an occurrence.
 */
/**
 * The distinct meals feeding the shopping list — the source list for the
 * Shop filter pills (spec 2026-07-13-shop-meal-pills-design.md). Planned
 * picks first in date order (deduplicated by id: a dish planned twice gets
 * one pill), then staged recipes not already present as a pick.
 */
export function collectShopMeals(
  plan: Record<ISODate, DayPlan>,
  todayIso: ISODate,
  staged: Recipe[] = [],
): Recipe[] {
  const meals: Recipe[] = [];
  const seen = new Set<string>();
  const stagedById = new Map(staged.map((recipe) => [recipe.id, recipe]));
  const dates = Object.keys(plan).sort() as ISODate[];
  for (const date of dates) {
    if (date < todayIso) continue;
    const day = plan[date];
    const pick = activePickFor(day);
    if (pick && !seen.has(pick.id)) {
      seen.add(pick.id);
      meals.push(stagedById.get(pick.id) ?? pick);
    }
  }
  for (const recipe of stagedById.values()) {
    if (!seen.has(recipe.id)) {
      seen.add(recipe.id);
      meals.push(recipe);
    }
  }
  return meals;
}

export function aggregateIngredients(
  plan: Record<ISODate, DayPlan>,
  todayIso: ISODate,
  staged: Recipe[] = [],
  excludeIds?: ReadonlySet<string>,
): ShopItem[] {
  const map = new Map<string, ShopItem>();
  // One {amount, unit} per occurrence; null once any occurrence arrives
  // without a parsed amount (that item can never sum honestly).
  const sums = new Map<string, { amount: number; unit: string | null }[] | null>();

  const picks: Recipe[] = [];
  const stagedById = new Map(staged.map((recipe) => [recipe.id, recipe]));
  for (const [date, day] of Object.entries(plan)) {
    if (date < todayIso) continue;
    const pick = activePickFor(day);
    if (pick) picks.push(stagedById.get(pick.id) ?? pick);
  }

  const pickedIds = new Set(picks.map((pick) => pick.id));
  for (const recipe of stagedById.values()) {
    if (!pickedIds.has(recipe.id)) picks.push(recipe);
  }

  for (const pick of picks) {
    // Pill-toggled meals contribute nothing; both nights of a twice-planned
    // dish drop together (pills are per-dish, not per-night — spec).
    if (excludeIds?.has(pick.id)) continue;
    if (!pick.ingredients?.length) continue;

    const flatIngredients = pick.ingredients.flatMap((group) => group.items ?? []);
    for (const ingredient of flatIngredients) {
      const rawName = ingredient.item?.trim();
      if (!rawName) continue;

      // parsed comes straight from the LLM — `name`/`canonicalKey` are
      // required strings but can arrive blank, which rendered nameless rows.
      const key =
        ingredient.parsed?.canonicalKey?.trim() || rawName.toLowerCase();
      const displayName = ingredient.parsed?.name?.trim() || rawName;
      const category: GroceryCategory =
        ingredient.parsed?.category ?? categorizeIngredient(displayName);
      const quantity = ingredient.quantity?.trim() || '';

      const parsedAmount = ingredient.parsed?.quantityAmount;
      const amount =
        typeof parsedAmount === 'number'
          ? { amount: parsedAmount, unit: ingredient.parsed?.quantityUnit ?? null }
          : parseSimpleQuantity(quantity);
      if (amount && sums.get(key) !== null) {
        const entries = sums.get(key) ?? [];
        entries.push(amount);
        sums.set(key, entries);
      } else if (!amount) {
        sums.set(key, null);
      }

      const existing = map.get(key);

      if (existing) {
        if (quantity) {
          const at = existing.quantities.indexOf(quantity);
          if (at === -1) {
            existing.quantities.push(quantity);
            existing.quantityCounts.push(1);
          } else {
            existing.quantityCounts[at] += 1;
          }
        }
        existing.recipeCount += 1;
        if (!existing.recipeTitles.includes(pick.title)) {
          existing.recipeTitles.push(pick.title);
        }
        continue;
      }

      map.set(key, {
        key,
        name: displayName,
        category,
        quantities: quantity ? [quantity] : [],
        quantityCounts: quantity ? [1] : [],
        recipeCount: 1,
        recipeTitles: [pick.title],
      });
    }
  }

  const items = Array.from(map.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  for (const item of items) {
    const entries = sums.get(item.key);
    if (!entries || entries.length < 2) continue;
    const units = new Set(entries.map((e) => unitKey(e.unit)));
    if (units.size !== 1) continue;
    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    const unit = displayUnit(entries.map((e) => e.unit), total);
    item.summedQuantity = unit ? `${formatAmount(total)} ${unit}` : formatAmount(total);
  }

  return items;
}

// A bare amount ("2") and an explicit "count" mean the same thing; "clove"
// and "cloves" are one unit.
function unitKey(unit: string | null): string | null {
  const u = unit?.trim().toLowerCase().replace(/\.$/, '') ?? '';
  if (!u || u === 'count') return null;
  return singular(u);
}

function singular(word: string): string {
  if (/(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length >= 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

// Keep the recipe's own wording: a plural form it used when the total is more
// than one ("15 cloves"), otherwise its singular form ("1 clove", "3 cup").
function displayUnit(units: (string | null)[], total: number): string | null {
  const written = units
    .map((u) => u?.trim() ?? '')
    .filter((u) => u && u.toLowerCase() !== 'count');
  if (written.length === 0) return null;
  const plural = written.find((u) => singular(u.toLowerCase()) !== u.toLowerCase());
  const single = written.find((u) => singular(u.toLowerCase()) === u.toLowerCase());
  return total > 1 ? plural ?? single ?? null : single ?? plural ?? null;
}

// 0.5 → "1/2", 1.5 → "1 1/2"; anything not near a kitchen fraction keeps
// two decimals at most.
const KITCHEN_FRACTIONS: [number, string][] = [
  [1 / 8, '1/8'],
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [3 / 8, '3/8'],
  [1 / 2, '1/2'],
  [5 / 8, '5/8'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
  [7 / 8, '7/8'],
];

function formatAmount(value: number): string {
  const whole = Math.floor(value);
  const frac = value - whole;
  if (frac < 0.000001) return String(whole);
  for (const [target, label] of KITCHEN_FRACTIONS) {
    if (Math.abs(frac - target) <= 0.005) {
      return whole > 0 ? `${whole} ${label}` : label;
    }
  }
  return String(Math.round(value * 100) / 100);
}

export function formatQuantity(item: ShopItem): string {
  if (item.summedQuantity) return item.summedQuantity;
  if (item.quantities.length === 0) return 'to taste';
  // Repeated lines that can't sum stay visible ("1 can + 1 can"), never
  // silently collapse into one.
  return item.quantities
    .flatMap((q, i) => Array.from({ length: item.quantityCounts[i] ?? 1 }, () => q))
    .join(' + ');
}

// Long dish names make poor filter pills: "Sheet Pan Chicken and Vegetables"
// → "Sheet Pan Chicken". Only past 20 characters: drop the last " with …"
// first, then (if still long) the last " and …", never leaving fewer than two
// words — so "Sweet and Sour Pork with Peppers" stays "Sweet and Sour Pork".
export function shortMealTitle(title: string): string {
  let short = title.trim();
  if (short.length <= 20) return short;
  for (const joiner of ['with', 'and']) {
    if (short.length <= 20) break;
    const m = short.match(new RegExp(`^(.+)\\s+${joiner}\\s+\\S.*$`, 'i'));
    if (m && m[1].trim().split(/\s+/).length >= 2) short = m[1].trim();
  }
  return short;
}
