import { describe, expect, mock, test } from 'bun:test';

import { todayISO } from '../features/week/weekDates';
import { idleTimer, resumeStepNumber } from '../features/cook/cookTimer';
import { mockRecipes } from '../services/fixtures/recipes';

const globalWithDisk = globalThis as typeof globalThis & { __qookTestDisk?: Map<string, string> };
const disk = (globalWithDisk.__qookTestDisk ??= new Map<string, string>());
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

  test('account cleanup (initial state) drops saved steps and timers', () => {
    useCookSession.getState().setStepIndex('r', 2);
    useCookSession.getState().setStepTimer('r', 0, {
      status: 'running',
      durationMs: 120_000,
      remainingMs: 90_000,
      endTimeMs: 1_000_000,
    });
    useCookSession.setState(useCookSession.getInitialState());
    expect(useCookSession.getState().stepIndexByRecipe).toEqual({});
    expect(useCookSession.getState().timersByRecipe).toEqual({});
  });

  test('timers survive remap, tick on wall clock, and clear with checks on finish while keeping servings', () => {
    const s = () => useCookSession.getState();
    s().setServings('old', 4);
    s().toggleChecked('old', 'row');
    s().setStepIndex('old', 2);
    s().setStepTimer('old', 0, {
      status: 'running',
      durationMs: 120_000,
      remainingMs: 120_000,
      endTimeMs: 10_000,
    });
    s().remapRecipe('old', 'new');
    expect(s().timersByRecipe.new?.[0]?.status).toBe('running');
    s().tickRecipeTimers('new', 12_000);
    expect(s().timersByRecipe.new?.[0]?.status).toBe('done');

    s().clearCookingProgress('new');
    expect(s().stepIndexByRecipe.new).toBeUndefined();
    expect(s().timersByRecipe.new).toBeUndefined();
    expect(s().byRecipe.new?.checked).toEqual({});
    expect(s().byRecipe.new?.servings).toBe(4);
    s().resetRecipe('new');
  });

  test('resumeStepNumber surfaces step 1 when a first-step timer is running, paused, or done', () => {
    expect(resumeStepNumber(0, undefined)).toBe(null);
    expect(resumeStepNumber(0, { 0: idleTimer(2) })).toBe(null);
    expect(
      resumeStepNumber(0, {
        0: { status: 'running', durationMs: 120_000, remainingMs: 90_000, endTimeMs: 500_000 },
      }),
    ).toBe(1);
    expect(
      resumeStepNumber(0, {
        0: { status: 'paused', durationMs: 120_000, remainingMs: 90_000 },
      }),
    ).toBe(1);
    expect(
      resumeStepNumber(0, {
        0: { status: 'done', durationMs: 120_000, remainingMs: 0 },
      }),
    ).toBe(1);
    expect(resumeStepNumber(2, undefined)).toBe(3);
  });
});
