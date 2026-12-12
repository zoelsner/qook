import AsyncStorage from '@react-native-async-storage/async-storage';
import type { EnergyTier, Recipe } from '@qook/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { recipeForServings } from '../lib/scaleQuantity';

import { addDaysISO, todayISO, type ISODate } from '../features/week/weekDates';

import { reconcileRecipeSnapshots } from './reconcileRecipeSnapshots';
import { nextDistinctPickIndex, selectDayRecipe } from './dayPlanSelection';
import { pruneShopChecks, reconcileShopChecks, toggleShopCheck, type ShopChecked } from './shopChecked';
import { aggregateIngredients } from '../features/shop/aggregateIngredients';
export { activePickFor, canSwapPick } from './dayPlanSelection';

const STAGING_TTL_DAYS = 7;

export interface DayPlan {
  energy?: EnergyTier;
  recipes?: Recipe[];
  pickIndex?: number;
  servings?: number;
  selectedAt?: string;
  cookedAt?: string;
}

export interface StagedShopRecipe {
  recipe: Recipe;
  stagedAt: ISODate;
  servings?: number;
}

interface WeekPlanState {
  plan: Record<ISODate, DayPlan>;
  savedRecipeIds: string[];
  shopStaging: StagedShopRecipe[];
  // Shop check-offs keyed by ShopItem.key; only checked keys are stored.
  shopChecked: ShopChecked;
  hasHydrated: boolean;

  setEnergy: (date: ISODate, tier: EnergyTier) => void;
  clearEnergy: (date: ISODate) => void;
  setRecipes: (date: ISODate, recipes: Recipe[]) => void;
  setPickIndex: (date: ISODate, idx: number) => void;
  setDayServings: (date: ISODate, servings: number) => void;
  swapPick: (date: ISODate) => void;
  commitSelection: (date: ISODate) => void;
  /** Cooking Mode finished: stamps cookedAt only while `recipeId` is still the day's pick. */
  markCooked: (date: ISODate, recipeId: string) => void;
  appendRecipeAndSelect: (date: ISODate, recipe: Recipe, servings?: number) => void;
  stageRecipeForShop: (recipe: Recipe, servings?: number) => void;
  reconcileRecipe: (oldId: string, recipe: Recipe) => void;
  toggleSavedRecipe: (id: string) => void;
  toggleShopChecked: (key: string) => void;
  pruneShopChecked: (liveKeys: readonly string[]) => void;
  remapSavedRecipe: (oldId: string, newId: string) => void;
  clearDay: (date: ISODate) => void;
  clearFuture: () => void;
  clearAll: () => void;

  _setHydrated: () => void;
}

export const useWeekPlan = create<WeekPlanState>()(
  persist(
    (set, get) => ({
      plan: {},
      savedRecipeIds: [],
      shopStaging: [],
      shopChecked: {},
      hasHydrated: false,

      setEnergy: (date, energy) =>
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: { ...state.plan[date], energy },
          },
        })),

      clearEnergy: (date) =>
        set((state) => {
          const nextDay = { ...(state.plan[date] ?? {}) };
          delete nextDay.energy;
          return {
            plan: {
              ...state.plan,
              [date]: nextDay,
            },
          };
        }),

      setRecipes: (date, recipes) =>
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: selectDayRecipe(state.plan[date], recipes, 0),
          },
        })),

      setPickIndex: (date, pickIndex) =>
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: selectDayRecipe(state.plan[date], state.plan[date]?.recipes ?? [], pickIndex),
          },
        })),

      setDayServings: (date, servings) =>
        set((state) => {
          const day = state.plan[date];
          if (!day?.recipes?.[day.pickIndex ?? 0]) return state;
          return { plan: { ...state.plan, [date]: selectDayRecipe(day, day.recipes, day.pickIndex ?? 0, servings) } };
        }),

      swapPick: (date) => {
        const day = get().plan[date];
        const next = nextDistinctPickIndex(day);
        if (next == null || !day?.recipes) return;
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: selectDayRecipe(state.plan[date], day.recipes!, next),
          },
        }));
      },

      commitSelection: (date) =>
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: {
              ...state.plan[date],
              selectedAt: new Date().toISOString(),
            },
          },
        })),

      markCooked: (date, recipeId) =>
        set((state) => {
          const day = state.plan[date];
          if (day?.recipes?.[day.pickIndex ?? 0]?.id !== recipeId) return state;
          // A cooked dinner counts as chosen, so it always reaches YOU'VE COOKED.
          const now = new Date().toISOString();
          return { plan: { ...state.plan, [date]: { ...day, selectedAt: day.selectedAt ?? now, cookedAt: now } } };
        }),

      appendRecipeAndSelect: (date, recipe, servings) => {
        const existing = get().plan[date];
        const selectedAt = new Date().toISOString();

        if (!existing?.recipes?.length) {
          set((state) => ({
            plan: {
              ...state.plan,
              [date]: {
                ...selectDayRecipe(state.plan[date], [recipe], 0, servings),
                selectedAt,
              },
            },
          }));
          return;
        }

        const existingIndex = existing.recipes.findIndex((item) => item.id === recipe.id);
        if (existingIndex >= 0) {
          // Same id re-appended: adopt the fresh object too, not just the
          // selection — a background phase-2 fill re-appends the same id with
          // real ingredients, and keeping the stale skeleton would leave Shop
          // aggregation empty for this day.
          set((state) => ({
            plan: {
              ...state.plan,
              [date]: {
                ...selectDayRecipe(state.plan[date], state.plan[date]!.recipes!.map((item, i) =>
                  i === existingIndex ? recipe : item
                ), existingIndex, servings),
                selectedAt,
              },
            },
          }));
          return;
        }

        const mergedRecipes = [...existing.recipes, recipe];
        set((state) => ({
          plan: {
            ...state.plan,
            [date]: {
              ...selectDayRecipe(state.plan[date], mergedRecipes, mergedRecipes.length - 1, servings),
              selectedAt,
            },
          },
        }));
      },

      reconcileRecipe: (oldId, recipe) =>
        set((state) => reconcileRecipeSnapshots(state, oldId, recipe)),

      stageRecipeForShop: (recipe, servings = recipe.servings) => {
        const today = todayISO();
        const cutoff = addDaysISO(today, -STAGING_TTL_DAYS);
        set((state) => ({
          shopStaging: [
            ...state.shopStaging.filter(
              (staged) => staged.stagedAt >= cutoff && staged.recipe.id !== recipe.id,
            ),
            { recipe, stagedAt: today, servings },
          ],
        }));
      },

      toggleSavedRecipe: (id) =>
        set((state) => ({
          savedRecipeIds: state.savedRecipeIds.includes(id)
            ? state.savedRecipeIds.filter((x) => x !== id)
            : [...state.savedRecipeIds, id],
        })),

      toggleShopChecked: (key) =>
        set((state) => ({ shopChecked: toggleShopCheck(state.shopChecked, key) })),

      pruneShopChecked: (liveKeys) =>
        set((state) => {
          const shopChecked = pruneShopChecks(state.shopChecked, liveKeys);
          return shopChecked === state.shopChecked ? state : { shopChecked };
        }),

      // A phase-2 fill can cache-hit the signature dedup and hand back a
      // different recipe id than the skeleton the user saved. Follow the swap
      // so the heart doesn't point at a dead id.
      remapSavedRecipe: (oldId, newId) =>
        set((state) => {
          if (oldId === newId || !state.savedRecipeIds.includes(oldId)) return state;
          return {
            savedRecipeIds: [
              ...state.savedRecipeIds.filter((x) => x !== oldId && x !== newId),
              newId,
            ],
          };
        }),

      clearDay: (date) =>
        set((state) => {
          const next = { ...state.plan };
          delete next[date];
          return { plan: next };
        }),

      clearFuture: () => {
        const today = todayISO();
        set((state) => {
          const next: Record<ISODate, DayPlan> = {};
          for (const [date, day] of Object.entries(state.plan)) {
            if (date <= today) next[date] = day;
          }
          return { plan: next };
        });
      },

      clearAll: () => set({ plan: {}, shopStaging: [], savedRecipeIds: [], shopChecked: {} }),

      _setHydrated: () => set({ hasHydrated: true }),
    }),
    {
      name: 'qook.weekPlan.v1',
      storage: createJSONStorage(() => AsyncStorage),
      // v3 (2026-07-06): added savedRecipeIds. Bumping discards v2 caches so
      // rehydration starts with an empty saved list rather than an undefined
      // field. Bumping discards existing plans, so additive fields (shopChecked)
      // default in merge instead.
      version: 3,
      partialize: (state) => ({
        plan: state.plan,
        savedRecipeIds: state.savedRecipeIds,
        shopStaging: state.shopStaging,
        shopChecked: state.shopChecked,
      }),
      merge: (persistedState, currentState) => {
        const persistedPlan = (persistedState as Partial<WeekPlanState> | undefined)?.plan ?? {};
        const mergedPlan: Record<ISODate, DayPlan> = { ...persistedPlan };

        for (const [date, day] of Object.entries(currentState.plan)) {
          mergedPlan[date] = { ...mergedPlan[date], ...day };
        }

        const persistedSaved =
          (persistedState as Partial<WeekPlanState> | undefined)?.savedRecipeIds ?? [];

        const persistedStaging =
          (persistedState as Partial<WeekPlanState> | undefined)?.shopStaging ?? [];

        const persistedChecked =
          (persistedState as Partial<WeekPlanState> | undefined)?.shopChecked ?? {};

        return {
          ...currentState,
          ...(persistedState as object),
          plan: mergedPlan,
          savedRecipeIds: persistedSaved,
          shopStaging: persistedStaging,
          shopChecked: persistedChecked,
        };
      },
      onRehydrateStorage: () => (state) => {
        state?._setHydrated();
      },
    },
  ),
);

// Reconcile Shop check-offs on every plan or staging change, not only while
// Shop is mounted. Skips rehydration (prev is not hydrated yet), which would
// otherwise compare against an empty plan and wipe every check.
useWeekPlan.subscribe((state, prev) => {
  if (!prev.hasHydrated) return;
  if (state.plan === prev.plan && state.shopStaging === prev.shopStaging) return;
  const today = todayISO();
  const keys = (s: WeekPlanState) =>
    aggregateIngredients(s.plan, today, activeStagedRecipes(s.shopStaging, today)).map((i) => i.key);
  const shopChecked = reconcileShopChecks(state.shopChecked, keys(prev), keys(state));
  if (shopChecked !== state.shopChecked) useWeekPlan.setState({ shopChecked });
});

export function taggedFutureOrTodayDays(
  plan: Record<ISODate, DayPlan>,
  todayIso: ISODate,
): ISODate[] {
  return Object.keys(plan)
    .filter((date) => date >= todayIso && plan[date]?.energy != null)
    .sort();
}

export function recentSelectedDays(
  plan: Record<ISODate, DayPlan>,
  todayIso: ISODate,
  limit: number,
): ISODate[] {
  return Object.keys(plan)
    .filter((date) => date < todayIso && plan[date]?.selectedAt != null && plan[date]?.recipes?.length)
    .sort((a, b) => (a < b ? 1 : -1))
    .slice(0, limit);
}

export function activeStagedRecipes(
  staging: StagedShopRecipe[],
  todayIso: ISODate,
): Recipe[] {
  const cutoff = addDaysISO(todayIso, -STAGING_TTL_DAYS);
  return staging.filter((item) => item.stagedAt >= cutoff)
    .map((item) => recipeForServings(item.recipe, item.servings ?? item.recipe.servings));
}
