import { StorageKeys, writeString, type AuthMode } from '../lib/storage';
import { localAccount } from './localAccount';
import { supabase } from './supabase';

export async function completeSignIn(mode: Exclude<AuthMode, 'guest'>) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session || data.session.user.is_anonymous) throw new Error('sign_in_required');
  await localAccount.prepare(data.session.user.id);
  await writeString(StorageKeys.authMode, mode);
}
