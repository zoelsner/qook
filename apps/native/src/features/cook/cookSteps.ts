// Pure Cooking Mode helpers (no React Native imports, so `bun test` runs them).
import type { Recipe } from '@qook/shared';

import { scaledIngredientQuantity } from '../../lib/scaleQuantity';
import { rowKeyFor } from '../recipe/ingredientRowKey';
import { splitStepInstruction } from '../recipe/stepPresentation';

export interface CookIngredient {
  /** Same key as Recipe Detail's checklist (shared cook-session entry). */
  rowId: string;
  name: string;
  scaledQuantity?: string;
  notes?: string;
}

export type MatchedStepIngredient = Pick<CookIngredient, 'rowId' | 'name' | 'scaledQuantity'>;

export interface CookStep {
  index: number;
  total: number;
  /** 1-based section ("move") number. */
  sectionNumber: number;
  sectionTitle: string;
  sectionObjective: string;
  instruction: string;
  lead: string;
  rest: string;
  durationMin?: number;
  ingredients: MatchedStepIngredient[];
}

/** Every ingredient row in recipe order, scaled to `servings`. */
export function cookIngredients(recipe: Recipe, servings = recipe.servings): CookIngredient[] {
  const factor = recipe.servings > 0 ? servings / recipe.servings : 1;
  return recipe.ingredients.flatMap((group, gIdx) =>
    group.items.map((ing, iIdx) => ({
      rowId: rowKeyFor(group, ing, gIdx, iIdx),
      name: ing.item,
      scaledQuantity: scaledIngredientQuantity(ing, factor),
      notes: ing.notes?.trim() || undefined,
    })),
  );
}

export function flattenCookSteps(recipe: Recipe, servings = recipe.servings): CookStep[] {
  const rows = cookIngredients(recipe, servings);
  const matchers = rows.map((row) => ({ row, matcher: ingredientMatcher(row.name) }));
  const total = recipe.steps.reduce((n, section) => n + section.steps.length, 0);
  const out: CookStep[] = [];
  recipe.steps.forEach((section, sIdx) => {
    for (const step of section.steps) {
      const words = tokenize(step.instruction);
      const { lead, rest } = splitStepInstruction(step.instruction);
      out.push({
        index: out.length,
        total,
        sectionNumber: sIdx + 1,
        sectionTitle: section.title,
        sectionObjective: section.objective,
        instruction: step.instruction,
        lead,
        rest,
        durationMin: step.durationMin > 0 ? step.durationMin : undefined,
        ingredients: matchers
          .filter(({ matcher }) => matcher(words))
          .map(({ row }) => ({ rowId: row.rowId, name: row.name, scaledQuantity: row.scaledQuantity })),
      });
    }
  });
  return out;
}

export function clampStepIndex(index: number, total: number): number {
  if (total <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.floor(index)), total - 1);
}

/** 480 → "8:00", 65 → "1:05", 3725 → "1:02:05". */
export function formatTimerSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

// ---- Ingredient ↔ step matching ------------------------------------------

// Prep / size / grade words that never identify an ingredient.
const DESCRIPTORS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'with', 'plus', 'more', 'taste', 'serving',
  'optional', 'divided', 'about', 'fresh', 'freshly', 'large', 'small', 'medium', 'chopped',
  'minced', 'diced', 'sliced', 'grated', 'shredded', 'boneless', 'skinless', 'skin', 'on',
  'extra', 'virgin', 'kosher', 'flaky', 'sea', 'fine', 'finely', 'coarse', 'coarsely', 'ground',
  'low', 'sodium', 'reduced', 'unsalted', 'salted', 'packed', 'whole', 'raw', 'frozen', 'thawed',
  'ripe', 'room', 'temperature', 'cold', 'warm', 'softened', 'melted', 'peeled', 'trimmed',
  'halved', 'quartered', 'cut', 'into', 'inch', 'piece', 'thinly', 'roughly',
]);
// Colour / treatment words: identifying only when nothing else is left.
const MODIFIERS = new Set([
  'white', 'black', 'red', 'green', 'yellow', 'brown', 'dark', 'light', 'toasted', 'roasted',
  'sweet', 'hot', 'smoked', 'dry', 'dried', 'baby', 'young',
]);
// Cuts and portions: the ingredient is the word before ("salmon fillets").
const CUTS = new Set([
  'fillet', 'breast', 'thigh', 'drumstick', 'clove', 'sprig', 'stalk', 'stem', 'bunch', 'head',
  'wedge', 'slice', 'strip', 'can', 'chunk', 'floret', 'leaf', 'leave',
]);
// Forms: both the base and the form must appear ("rice vinegar", "sesame oil").
const FORMS = new Set([
  'oil', 'vinegar', 'sauce', 'paste', 'powder', 'juice', 'stock', 'broth', 'seed', 'flake',
  'wine', 'syrup', 'extract', 'zest', 'flour', 'starch', 'pepper', 'milk', 'cream',
]);
// Products made from the word before them: "garlic" in "garlic powder" is not garlic.
const DERIVED = new Set([
  'oil', 'vinegar', 'sauce', 'paste', 'powder', 'stock', 'broth', 'wine', 'flour', 'starch',
  'milk', 'extract', 'syrup',
]);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+/g) ?? []).map(stem);
}

/** Whether `word` appears in `words` as an ingredient, not as a form base ("rice" in "rice vinegar"). */
function mentions(words: string[], word: string, asBase = false): boolean {
  return words.some((w, i) => w === word && (asBase || !DERIVED.has(words[i + 1] ?? '')));
}

function ingredientMatcher(name: string): (words: string[]) => boolean {
  const significant = tokenize(name).filter((t) => !DESCRIPTORS.has(t));
  if (significant.length === 0) return () => false;
  const core = significant.filter((t) => !MODIFIERS.has(t));
  const tokens = core.length > 0 ? core : significant;
  const head = tokens[tokens.length - 1];
  const base = tokens.slice(0, -1);
  if (FORMS.has(head)) {
    return (words) => mentions(words, head, true) && base.every((t) => mentions(words, t, true));
  }
  if (CUTS.has(head) && base.length > 0) {
    return (words) => base.some((t) => mentions(words, t));
  }
  return (words) => mentions(words, head);
}
