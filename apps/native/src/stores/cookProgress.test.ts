import { describe, expect, mock, test } from 'bun:test';

import { todayISO } from '../features/week/weekDates';
import { mockRecipes } from '../services/fixtures/recipes';

const disk = new Map<string, string>();
mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => disk.get(k) ?? null,
    setItem: async (k: string, v: string) => void disk.set(k, v),
    removeItem: async (k: string) => void disk.delete(k),
  },
}));

const { useWeekPlan } = await import('./weekPlan');
const { useCookSession } = await import('./cookSession');
const [recipeA, recipeB] = mockRecipes;

describe('weekPlan.markCooked', () => {
  test('stamps cookedAt on the day only while the recipe is its pick', () => {
    const today = todayISO();
    useWeekPlan.getState().appendRecipeAndSelect(today, recipeA);
    useWeekPlan.getState().markCooked(today, recipeB.id);
    expect(useWeekPlan.getState().plan[today].cookedAt).toBeUndefined();
    useWeekPlan.getState().markCooked(today, recipeA.id);
    expect(typeof useWeekPlan.getState().plan[today].cookedAt).toBe('string');
    expect(typeof useWeekPlan.getState().plan[today].selectedAt).toBe('string');
    useWeekPlan.getState().clearAll();
  });
});

describe('cookSession step index', () => {
  test('set, follow a recipe id swap, and clear', () => {
    const s = () => useCookSession.getState();
    s().setStepIndex('old', 3);
    s().toggleChecked('old', 'row');
    s().remapRecipe('old', 'new');
    expect(s().stepIndexByRecipe).toEqual({ new: 3 });
    expect(s().byRecipe.new.checked.row).toBe(true);
    s().clearStepIndex('new');
    expect(s().stepIndexByRecipe).toEqual({});
    s().setStepIndex('new', 1);
    s().resetRecipe('new');
    expect(s().stepIndexByRecipe).toEqual({});
    expect(s().byRecipe.new).toBeUndefined();
  });

  test('account cleanup (initial state) drops saved steps', () => {
    useCookSession.getState().setStepIndex('r', 2);
    useCookSession.setState(useCookSession.getInitialState());
    expect(useCookSession.getState().stepIndexByRecipe).toEqual({});
  });
});
