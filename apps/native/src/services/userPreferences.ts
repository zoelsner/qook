import { usePrefs } from '../stores/prefs';
import { localAccount } from './localAccount';
import { supabase } from './supabase';
import { userPreferencesRow } from './userPreferencesPayload';

export async function syncUserPreferences(): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const userId = sessionData.session?.user.id;
  if (!userId) throw new Error('no_session');

  await localAccount.assertOwner(userId);
  const prefs = usePrefs.getState();
  const { error } = await supabase.from('user_preferences').upsert(
    {
      user_id: userId,
      ...userPreferencesRow(prefs),
    },
    { onConflict: 'user_id' }
  );

  if (error) {
    if (__DEV__) console.warn('[preferences] sync failed', error.message);
    throw new Error(
      "We couldn't save your preferences. Check your connection and try again."
    );
  }
}
