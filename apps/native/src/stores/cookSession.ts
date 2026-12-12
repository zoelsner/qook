import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Per-recipe cooking state that must survive closing the modal mid-cook:
 * the mise-en-place checklist and the serving override (Zach 2026-07-08:
 * "I closed out and now none of the items are selected").
 * Separate from weekPlan so plan resets never wipe an in-flight cook.
 * Cooking Mode's step lives here too, for "Resume cooking · Step N".
 */
interface RecipeCookState {
  checked: Record<string, boolean>;
  servings?: number;
}

export interface CookSessionState {
  byRecipe: Record<string, RecipeCookState>;
  /** Cooking Mode's current step (0-based), so "Resume cooking" lands where you left off. */
  stepIndexByRecipe: Record<string, number>;
  toggleChecked: (recipeId: string, rowId: string) => void;
  setServings: (recipeId: string, servings: number) => void;
  resetRecipe: (recipeId: string) => void;
  setStepIndex: (recipeId: string, index: number) => void;
  clearStepIndex: (recipeId: string) => void;
  remapRecipe: (oldId: string, newId: string) => void;
}

export const useCookSession = create<CookSessionState>()(
  persist(
    (set) => ({
      byRecipe: {},
      stepIndexByRecipe: {},
      toggleChecked: (recipeId, rowId) =>
        set((s) => {
          const cur = s.byRecipe[recipeId] ?? { checked: {} };
          return {
            byRecipe: {
              ...s.byRecipe,
              [recipeId]: {
                ...cur,
                checked: { ...cur.checked, [rowId]: !cur.checked[rowId] },
              },
            },
          };
        }),
      setServings: (recipeId, servings) =>
        set((s) => {
          const cur = s.byRecipe[recipeId] ?? { checked: {} };
          return {
            byRecipe: { ...s.byRecipe, [recipeId]: { ...cur, servings } },
          };
        }),
      setStepIndex: (recipeId, index) =>
        set((s) =>
          s.stepIndexByRecipe[recipeId] === index
            ? s
            : { stepIndexByRecipe: { ...s.stepIndexByRecipe, [recipeId]: index } },
        ),
      clearStepIndex: (recipeId) =>
        set((s) => {
          if (!(recipeId in s.stepIndexByRecipe)) return s;
          const stepIndexByRecipe = { ...s.stepIndexByRecipe };
          delete stepIndexByRecipe[recipeId];
          return { stepIndexByRecipe };
        }),
      remapRecipe: (oldId, newId) => set(s => {
        if (oldId === newId) return s;
        const original = s.byRecipe[oldId];
        const step = s.stepIndexByRecipe[oldId];
        if (!original && step == null) return s;
        const byRecipe = { ...s.byRecipe };
        if (original) {
          const target = s.byRecipe[newId];
          delete byRecipe[oldId];
          byRecipe[newId] = { ...target, ...original, checked: { ...target?.checked, ...original.checked } };
        }
        const stepIndexByRecipe = { ...s.stepIndexByRecipe };
        if (step != null) {
          delete stepIndexByRecipe[oldId];
          stepIndexByRecipe[newId] = step;
        }
        return { byRecipe, stepIndexByRecipe };
      }),
      resetRecipe: (recipeId) =>
        set((s) => {
          const next = { ...s.byRecipe };
          delete next[recipeId];
          const stepIndexByRecipe = { ...s.stepIndexByRecipe };
          delete stepIndexByRecipe[recipeId];
          return { byRecipe: next, stepIndexByRecipe };
        }),
    }),
    {
      name: 'qook-cook-session',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
