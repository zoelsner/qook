import { describe, expect, test } from 'bun:test';
import type { Recipe } from '@qook/shared';

import { rowKeyFor } from '../recipe/ingredientRowKey';
import { clampStepIndex, cookIngredients, flattenCookSteps, formatTimerSeconds } from './cookSteps';
import { addMinute, idleTimer, pauseTimer, resetTimer, startTimer, tickTimer } from './cookTimer';

const RECIPE = {
  id: 'r1',
  title: 'Miso-Honey Glazed Salmon with Snap Peas',
  servings: 2,
  ingredients: [
    {
      title: 'Salmon',
      role: 'main',
      items: [
        { item: 'salmon fillets', quantity: '2 fillets (about 6 oz each)', notes: 'Pat dry.' },
        { item: 'kosher salt', quantity: '1/2 tsp' },
        { item: 'neutral oil', quantity: '1 tbsp' },
      ],
    },
    {
      title: 'Glaze',
      role: 'sauce',
      items: [
        { item: 'white miso', quantity: '1 tbsp' },
        { item: 'honey', quantity: '1 tbsp' },
        { item: 'rice vinegar', quantity: '2 tsp' },
        { item: 'toasted sesame oil', quantity: '1 tsp' },
      ],
    },
    {
      title: 'Side',
      role: 'side',
      items: [
        { item: 'snap peas', quantity: '8 oz' },
        { item: 'scallions', quantity: '2' },
        { item: 'jasmine rice', quantity: '1 cup' },
        { item: 'garlic cloves', quantity: '2' },
        { item: 'unsalted butter', quantity: '1 tbsp' },
        { item: 'extra-virgin olive oil', quantity: '1 tbsp' },
      ],
    },
  ],
  steps: [
    {
      title: 'Prep',
      objective: 'Get everything ready.',
      steps: [
        { instruction: 'Season the salmon fillets with salt. Let rest.', durationMin: 10 },
        { instruction: 'Whisk the white miso, honey and rice vinegar until smooth.', durationMin: 2 },
      ],
    },
    {
      title: 'Glaze and broil salmon',
      objective: 'Lacquer the fish.',
      steps: [
        { instruction: 'Heat the neutral oil and sear the salmon skin-side down.', durationMin: 4 },
        { instruction: 'Toss snap peas and sliced scallions with sesame oil.', durationMin: 0 },
      ],
    },
    {
      title: 'Serve',
      objective: '',
      steps: [
        { instruction: 'Melt the butter with olive oil. Serve over rice.', durationMin: 1 },
        { instruction: 'Drizzle with rice vinegar and garlic powder.', durationMin: 1 },
      ],
    },
  ],
} as unknown as Recipe;

const names = (stepIdx: number, servings?: number) =>
  flattenCookSteps(RECIPE, servings)[stepIdx].ingredients.map((i) => i.name);

describe('flattenCookSteps', () => {
  test('flattens sections into ordered steps with section context', () => {
    const steps = flattenCookSteps(RECIPE);
    expect(steps.length).toBe(6);
    expect(steps.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(steps.every((s) => s.total === 6)).toBe(true);
    expect(steps[2].sectionNumber).toBe(2);
    expect(steps[2].sectionTitle).toBe('Glaze and broil salmon');
    expect(steps[2].sectionObjective).toBe('Lacquer the fish.');
    expect(steps[0].lead).toBe('Season the salmon fillets with salt.');
    expect(steps[0].lead + steps[0].rest).toBe(steps[0].instruction);
    expect(steps[0].durationMin).toBe(10);
    expect(steps[3].durationMin).toBeUndefined();
  });

  test('matches singular/plural and multi-word ingredients', () => {
    expect(names(0)).toEqual(['salmon fillets', 'kosher salt']);
    expect(names(1)).toEqual(['white miso', 'honey', 'rice vinegar']);
    expect(names(2)).toEqual(['salmon fillets', 'neutral oil']);
    expect(names(3)).toEqual(['toasted sesame oil', 'snap peas', 'scallions']);
  });

  test('keeps look-alike ingredients apart', () => {
    // "olive oil" is not sesame/neutral oil, "butter" is not salt, and
    // "rice" alone is the rice, never rice vinegar.
    expect(names(4)).toEqual(['jasmine rice', 'unsalted butter', 'extra-virgin olive oil']);
    // "rice vinegar" is not the rice; "garlic powder" is not garlic cloves.
    expect(names(5)).toEqual(['rice vinegar']);
  });

  test('chips carry the detail checklist row key and scaled quantity', () => {
    const [salmon, salt] = flattenCookSteps(RECIPE, 4)[0].ingredients;
    expect(salmon.rowId).toBe(rowKeyFor(RECIPE.ingredients[0], RECIPE.ingredients[0].items[0], 0, 0));
    expect(salmon.scaledQuantity).toBe('4 fillets (about 6 oz each)');
    expect(salt.scaledQuantity).toBe('1 tsp');
    expect(flattenCookSteps(RECIPE)[0].ingredients[1].scaledQuantity).toBe('1/2 tsp');
  });

  test('cookIngredients lists every row in recipe order with notes', () => {
    const rows = cookIngredients(RECIPE);
    expect(rows.length).toBe(13);
    expect(rows[0]).toEqual({
      rowId: 'main-0-0-salmon fillets',
      name: 'salmon fillets',
      scaledQuantity: '2 fillets (about 6 oz each)',
      notes: 'Pat dry.',
    });
  });

  test('a recipe with no steps flattens to nothing', () => {
    expect(flattenCookSteps({ ...RECIPE, steps: [] } as Recipe)).toEqual([]);
  });
});

const PANTRY = {
  id: 'r2',
  title: 'Pantry Chili',
  servings: 2,
  ingredients: [
    {
      title: 'Main',
      role: 'main',
      items: [
        { item: 'canned tuna in olive oil', quantity: '1 can' },
        { item: 'fire-roasted diced tomatoes', quantity: '1 can' },
        { item: 'tomato paste', quantity: '2 tbsp' },
        { item: 'kidney beans', quantity: '1 can' },
        { item: 'chicken broth', quantity: '1 cup' },
        { item: 'miso paste', quantity: '1 tbsp' },
        { item: 'soy sauce', quantity: '1 tbsp' },
        { item: 'sucuk (turkish garlic sausage), sliced', quantity: '4 oz' },
        { item: 'mayo or yogurt', quantity: '2 tbsp' },
        { item: 'neutral oil', quantity: '1 tbsp' },
      ],
    },
  ],
  steps: [
    {
      title: 'Cook',
      objective: '',
      steps: [
        { instruction: 'Add tomatoes, drained beans, broth.', durationMin: 5 },
        { instruction: 'Whisk miso and soy. Toss with the sauce.', durationMin: 1 },
        { instruction: 'Heat 1 tbsp oil; render sucuk. Drain tuna and fold in yogurt.', durationMin: 3 },
        { instruction: 'Stir in tomato paste.', durationMin: 1 },
      ],
    },
  ],
} as unknown as Recipe;

describe('ingredient matching on real-world names', () => {
  const pantry = (stepIdx: number) => flattenCookSteps(PANTRY)[stepIdx].ingredients.map((i) => i.name);

  test('punctuation ends a phrase: "beans, broth" is beans and broth', () => {
    expect(pantry(0)).toEqual(['fire-roasted diced tomatoes', 'kidney beans', 'chicken broth']);
  });

  test('a base names its form ("miso", "soy"), but "the sauce" alone does not', () => {
    expect(pantry(1)).toEqual(['miso paste', 'soy sauce']);
  });

  test('descriptive names match on the ingredient itself; a lone form noun matches its only row', () => {
    expect(pantry(2)).toEqual([
      'canned tuna in olive oil',
      'sucuk (turkish garlic sausage), sliced',
      'mayo or yogurt',
      'neutral oil',
    ]);
  });

  test('a base that is its own row ("tomatoes") never stands in for its form', () => {
    expect(pantry(0).includes('tomato paste')).toBe(false);
    expect(pantry(3)).toEqual(['tomato paste']);
  });

  test('a lone form noun shared by several rows stays ambiguous', () => {
    // RECIPE has neutral, sesame and olive oil: a bare "oil" names none of them.
    const steps = flattenCookSteps({
      ...RECIPE,
      steps: [{ title: 'Cook', objective: '', steps: [{ instruction: 'Heat the oil.', durationMin: 1 }] }],
    } as Recipe);
    expect(steps[0].ingredients).toEqual([]);
  });
});

describe('clampStepIndex', () => {
  test('keeps a saved step inside the recipe', () => {
    expect(clampStepIndex(3, 6)).toBe(3);
    expect(clampStepIndex(9, 6)).toBe(5);
    expect(clampStepIndex(-1, 6)).toBe(0);
    expect(clampStepIndex(2, 0)).toBe(0);
    expect(clampStepIndex(Number.NaN, 6)).toBe(0);
  });
});

describe('formatTimerSeconds', () => {
  test('formats minutes and seconds', () => {
    expect(formatTimerSeconds(480)).toBe('8:00');
    expect(formatTimerSeconds(65)).toBe('1:05');
    expect(formatTimerSeconds(0)).toBe('0:00');
    expect(formatTimerSeconds(-3)).toBe('0:00');
    expect(formatTimerSeconds(59.2)).toBe('1:00');
    expect(formatTimerSeconds(3725)).toBe('1:02:05');
  });
});

describe('cook timer', () => {
  test('runs off the wall clock across pause and resume', () => {
    let t = idleTimer(8);
    expect(t.remainingMs).toBe(480_000);
    t = startTimer(t, 1_000);
    t = tickTimer(t, 61_000);
    expect(t.status).toBe('running');
    expect(t.remainingMs).toBe(420_000);
    t = pauseTimer(t, 121_000);
    expect(t).toEqual({ status: 'paused', durationMs: 480_000, remainingMs: 360_000 });
    // Time passing while paused changes nothing.
    expect(tickTimer(t, 999_000)).toBe(t);
    t = startTimer(t, 500_000);
    expect(tickTimer(t, 560_000).remainingMs).toBe(300_000);
  });

  test('finishes at zero, even after a long background gap', () => {
    const t = tickTimer(startTimer(idleTimer(1), 0), 10 * 60_000);
    expect(t).toEqual({ status: 'done', durationMs: 60_000, remainingMs: 0 });
  });

  test('+1m extends running, paused and finished timers; reset restores the step time', () => {
    const running = addMinute(startTimer(idleTimer(2), 0), 30_000);
    expect(tickTimer(running, 30_000).remainingMs).toBe(150_000);
    expect(addMinute(pauseTimer(startTimer(idleTimer(2), 0), 60_000), 0).remainingMs).toBe(120_000);
    const done = tickTimer(startTimer(idleTimer(1), 0), 60_000);
    const extended = addMinute(done, 100_000);
    expect(extended.status).toBe('running');
    expect(tickTimer(extended, 130_000).remainingMs).toBe(30_000);
    expect(resetTimer(extended)).toEqual({ status: 'idle', durationMs: 60_000, remainingMs: 60_000 });
  });
});
