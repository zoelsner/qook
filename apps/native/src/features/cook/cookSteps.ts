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
  // A form noun ("oil", "broth") names an ingredient on its own only when
  // exactly one ingredient row ends in it; a base ("miso", "tomato") names
  // its form only when no other row is that ingredient itself.
  const headCounts = new Map<string, number>();
  const identities = new Set<string>();
  for (const { matcher } of matchers) {
    for (const head of new Set(matcher.heads)) headCounts.set(head, (headCounts.get(head) ?? 0) + 1);
    for (const id of matcher.identities) identities.add(id);
  }
  const ctx: MatchContext = {
    uniqueHead: (head) => headCounts.get(head) === 1,
    isIdentity: (token) => identities.has(token),
  };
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
          .filter(({ matcher }) => matcher.match(words, ctx))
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
  'a', 'an', 'the', 'of', 'for', 'to', 'with', 'plus', 'more', 'taste', 'serving',
  'optional', 'divided', 'about', 'fresh', 'freshly', 'large', 'small', 'medium', 'chopped',
  'minced', 'diced', 'sliced', 'grated', 'shredded', 'boneless', 'skinless', 'skin', 'on',
  'extra', 'virgin', 'kosher', 'flaky', 'sea', 'fine', 'finely', 'coarse', 'coarsely', 'ground',
  'low', 'sodium', 'reduced', 'unsalted', 'salted', 'packed', 'whole', 'raw', 'frozen', 'thawed',
  'ripe', 'room', 'temperature', 'cold', 'warm', 'softened', 'melted', 'peeled', 'trimmed',
  'halved', 'quartered', 'cut', 'into', 'inch', 'piece', 'thinly', 'roughly', 'canned',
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
// Forms whose base alone names the ingredient: "miso" is the miso paste,
// "soy" the soy sauce, "sesame" the sesame seeds. The form word alone
// ("toss with the sauce") usually means the dish's own sauce, so it never does.
const BASE_FORMS = new Set(['sauce', 'paste', 'seed', 'flake', 'juice', 'zest']);
// Forms where the base is a different product ("rice" vs "rice vinegar"):
// the full name, or the form alone when only one ingredient has it.
const FORMS = new Set([
  ...BASE_FORMS,
  'oil', 'vinegar', 'powder', 'stock', 'broth', 'wine', 'syrup', 'extract', 'flour', 'starch',
  'milk', 'cream', 'pepper',
]);
// Seasoning "pepper" is rarely listed, so "pepper" alone never means bell pepper.
const FULL_NAME_ONLY = new Set(['pepper']);
// Products made from the word before them: "garlic" in "garlic powder" is not garlic.
const DERIVED = new Set([
  'oil', 'vinegar', 'sauce', 'paste', 'powder', 'stock', 'broth', 'wine', 'flour', 'starch',
  'milk', 'extract', 'syrup',
]);
/** Phrase boundary: "beans, broth" must not read as "bean broth". */
const BREAK = '|';

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[,.;:!?()]+/)
    .flatMap((segment, i) => {
      const words = (segment.match(/[a-z]+/g) ?? []).map(stem);
      return i === 0 ? words : [BREAK, ...words];
    });
}

/** Whether `word` appears in `words` as an ingredient, not as a form base ("rice" in "rice vinegar"). */
function mentions(words: string[], word: string, asBase = false): boolean {
  return words.some((w, i) => w === word && (asBase || !DERIVED.has(words[i + 1] ?? '')));
}

interface MatchContext {
  uniqueHead: (head: string) => boolean;
  isIdentity: (token: string) => boolean;
}

interface IngredientMatcher {
  /** Form nouns this ingredient ends in, for the unique-form rule. */
  heads: string[];
  /** Words that name this ingredient outright ("salmon", "tomato"). */
  identities: string[];
  match: (words: string[], ctx: MatchContext) => boolean;
}

/** "canned tuna in oil" → tuna; "sucuk (garlic sausage), sliced" → sucuk; "mayo or yogurt" → either. */
function nameAlternatives(name: string): string[] {
  const main = name.toLowerCase().replace(/\([^)]*\)/g, ' ').split(',')[0].split(/\s+in\s+/)[0];
  return main.split(/\s+or\s+|\s+and\s+|\s*\+\s*/).filter((part) => part.trim());
}

function phraseMatcher(phrase: string): IngredientMatcher | null {
  const significant = tokenize(phrase).filter((t) => t !== BREAK && !DESCRIPTORS.has(t));
  if (significant.length === 0) return null;
  const core = significant.filter((t) => !MODIFIERS.has(t));
  const tokens = core.length > 0 ? core : significant;
  const head = tokens[tokens.length - 1];
  const base = tokens.slice(0, -1);
  if (FORMS.has(head)) {
    const identifying = base.filter((t) => !FORMS.has(t));
    return {
      heads: [head],
      identities: [],
      match: (words, ctx) =>
        (mentions(words, head, true) && base.every((t) => mentions(words, t, true))) ||
        (BASE_FORMS.has(head) &&
          identifying.some((t) => !ctx.isIdentity(t) && mentions(words, t))) ||
        (!BASE_FORMS.has(head) &&
          !FULL_NAME_ONLY.has(head) &&
          ctx.uniqueHead(head) &&
          mentions(words, head, true)),
    };
  }
  if (CUTS.has(head) && base.length > 0) {
    return { heads: [], identities: base, match: (words) => base.some((t) => mentions(words, t)) };
  }
  return { heads: [], identities: [head], match: (words) => mentions(words, head) };
}

function ingredientMatcher(name: string): IngredientMatcher {
  const parts = nameAlternatives(name)
    .map(phraseMatcher)
    .filter((m): m is IngredientMatcher => m != null);
  return {
    heads: parts.flatMap((p) => p.heads),
    identities: parts.flatMap((p) => p.identities),
    match: (words, ctx) => parts.some((p) => p.match(words, ctx)),
  };
}
