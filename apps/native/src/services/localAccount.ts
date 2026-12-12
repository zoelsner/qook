import AsyncStorage from '@react-native-async-storage/async-storage';
import { queryClient } from '../lib/queryClient';
import { recipeCompletion } from './completeRecipe';
import { clearRequestedArtIds } from '../hooks/recipeArtState';
import { clearActiveRecipeImageRequests } from './recipeImageRequests';
import { resetUserPreferencesSync } from './userPreferencesSyncState';
import { StorageKeys } from '../lib/storage';
import { useCookSession } from '../stores/cookSession';
import { useGenerationSession } from '../stores/generationSession';
import { usePrefs } from '../stores/prefs';
import { useSwipeDeck } from '../stores/swipeDeck';
import { useWeekPlan } from '../stores/weekPlan';
import { createAccountOwnership } from './accountOwnership';

const stores = [useWeekPlan, usePrefs, useGenerationSession, useCookSession];

async function clearLocalData() {
  recipeCompletion.clear();
  clearActiveRecipeImageRequests();
  clearRequestedArtIds();
  resetUserPreferencesSync();
  queryClient.clear();
  // Finish any cold-start reads before resetting memory. An older hydration
  // must never restore the previous account's records after this point.
  await Promise.all(stores.map(store =>
    store.persist.hasHydrated() ? undefined : store.persist.rehydrate(),
  ));
  useSwipeDeck.setState(useSwipeDeck.getInitialState());
  await Promise.all([
    useWeekPlan.setState({ ...useWeekPlan.getInitialState(), hasHydrated: true }),
    usePrefs.setState({ ...usePrefs.getInitialState(), hasHydrated: true }),
    useGenerationSession.setState(useGenerationSession.getInitialState()),
    useCookSession.setState(useCookSession.getInitialState()),
  ]);
  await Promise.all(stores.map(store => {
    const { name, storage } = store.persist.getOptions();
    if (!name || !storage) throw new Error('Missing persisted store');
    return storage.removeItem(name);
  }));
}

export const localAccount = createAccountOwnership({
  readOwner: () => AsyncStorage.getItem(StorageKeys.localOwner),
  writeOwner: (id) => AsyncStorage.setItem(StorageKeys.localOwner, id),
}, clearLocalData);
