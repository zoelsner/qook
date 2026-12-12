import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { tickTimer, type CookTimer } from '../features/cook/cookTimer';

/**
 * Per-recipe cooking state that must survive closing the modal mid-cook:
 * the mise-en-place checklist, serving override, current step, and step timers
 * (Zach 2026-07-08: "I closed out and now none of the items are selected").
 * Separate from weekPlan so plan resets never wipe an in-flight cook.
 */
interface RecipeCookState {
  checked: Record<string, boolean>;
  servings?: number;
}

export interface CookSessionState {
  byRecipe: Record<string, RecipeCookState>;
  /** Cooking Mode's current step (0-based), so "Resume cooking" lands where you left off. */
  stepIndexByRecipe: Record<string, number>;
  /** Persisted per-step wall-clock timers so closing Cooking Mode never drops a running timer. */
  timersByRecipe: Record<string, Record<number, CookTimer>>;
  toggleChecked: (recipeId: string, rowId: string) => void;
  setServings: (recipeId: string, servings: number) => void;
  resetRecipe: (recipeId: string) => void;
  /** Clears step, timers, and prep checks after finishing a cook while preserving servings. */
  clearCookingProgress: (recipeId: string) => void;
  setStepIndex: (recipeId: string, index: number) => void;
  clearStepIndex: (recipeId: string) => void;
  setStepTimer: (recipeId: string, stepIndex: number, timer: CookTimer) => void;
  tickRecipeTimers: (recipeId: string, now: number) => void;
  remapRecipe: (oldId: string, newId: string) => void;
}

export const useCookSession = create<CookSessionState>()(
  persist(
    (set) => ({
      byRecipe: {},
      stepIndexByRecipe: {},
      timersByRecipe: {},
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
      setStepTimer: (recipeId, stepIndex, timer) =>
        set((s) => ({
          timersByRecipe: {
            ...s.timersByRecipe,
            [recipeId]: {
              ...(s.timersByRecipe[recipeId] ?? {}),
              [stepIndex]: timer,
            },
          },
        })),
      tickRecipeTimers: (recipeId, now) =>
        set((s) => {
          const prev = s.timersByRecipe[recipeId];
          if (!prev) return s;
          let next: Record<number, CookTimer> | null = null;
          for (const [key, t] of Object.entries(prev)) {
            const ticked = tickTimer(t, now);
            if (ticked !== t) {
              if (!next) next = { ...prev };
              next[Number(key)] = ticked;
            }
          }
          if (!next) return s;
          return { timersByRecipe: { ...s.timersByRecipe, [recipeId]: next } };
        }),
      clearCookingProgress: (recipeId) =>
        set((s) => {
          const cur = s.byRecipe[recipeId];
          const byRecipe = { ...s.byRecipe };
          if (cur?.servings != null) {
            byRecipe[recipeId] = { checked: {}, servings: cur.servings };
          } else {
            delete byRecipe[recipeId];
          }
          const stepIndexByRecipe = { ...s.stepIndexByRecipe };
          delete stepIndexByRecipe[recipeId];
          const timersByRecipe = { ...s.timersByRecipe };
          delete timersByRecipe[recipeId];
          return { byRecipe, stepIndexByRecipe, timersByRecipe };
        }),
      remapRecipe: (oldId, newId) => set(s => {
        if (oldId === newId) return s;
        const original = s.byRecipe[oldId];
        const step = s.stepIndexByRecipe[oldId];
        const timers = s.timersByRecipe[oldId];
        if (!original && step == null && !timers) return s;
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
        const timersByRecipe = { ...s.timersByRecipe };
        if (timers) {
          const targetTimers = s.timersByRecipe[newId];
          delete timersByRecipe[oldId];
          timersByRecipe[newId] = { ...targetTimers, ...timers };
        }
        return { byRecipe, stepIndexByRecipe, timersByRecipe };
      }),
      resetRecipe: (recipeId) =>
        set((s) => {
          const next = { ...s.byRecipe };
          delete next[recipeId];
          const stepIndexByRecipe = { ...s.stepIndexByRecipe };
          delete stepIndexByRecipe[recipeId];
          const timersByRecipe = { ...s.timersByRecipe };
          delete timersByRecipe[recipeId];
          return { byRecipe: next, stepIndexByRecipe, timersByRecipe };
        }),
    }),
    {
      name: 'qook-cook-session',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
