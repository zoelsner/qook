import { usePrefs } from '../stores/prefs';
import { localAccount } from './localAccount';
import { supabase } from './supabase';
import { userPreferencesRow } from './userPreferencesPayload';
import {
  isUserPreferencesSynced,
  markUserPreferencesSynced,
} from './userPreferencesSyncState';

export async function syncUserPreferences(): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = sessionData.session?.user.id;
  if (!userId) throw new Error('no_session');

  await localAccount.assertOwner(userId);
  const prefs = usePrefs.getState();
  const row = userPreferencesRow(prefs);
  if (isUserPreferencesSynced(userId, row)) return;

  const { error } = await supabase.from('user_preferences').upsert(
    {
      user_id: userId,
      ...row,
    },
    { onConflict: 'user_id' }
  );

  if (error) {
    if (__DEV__) console.warn('[preferences] sync failed', error.message);
    throw new Error(
      "We couldn't save your preferences. Check your connection and try again."
    );
  }
  markUserPreferencesSynced(userId, row);
}
