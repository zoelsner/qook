// Run in an isolated process: node scripts/verify-deletion-cleanup.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compile, screenCallback } from './native-verification.mjs';

const require = createRequire(import.meta.url);
const disk = new Map();
const storage = {
  getItem: async key => disk.get(key) ?? null,
  setItem: async (key, value) => { disk.set(key, value); },
  removeItem: async key => { disk.delete(key); },
};
// Load the actual Zustand stores and cleanup service against memory storage.
// These CommonJS hooks exist only in this standalone verification process.
// `__esModule` keeps TypeScript 6's `__importDefault` interop from wrapping
// the mock a second time.
require.cache[require.resolve('@react-native-async-storage/async-storage')] = {
  exports: { __esModule: true, default: storage },
};
require.extensions['.ts'] = (module, path) => module._compile(compile(readFileSync(path, 'utf8')), path);

const { StorageKeys, clearAuthFlags } = require('../src/lib/storage.ts');
const { queryClient } = require('../src/lib/queryClient.ts');
const { localAccount } = require('../src/services/localAccount.ts');
const { hasAppleIdentity } = require('../src/services/appleIdentity.ts');
const { useWeekPlan } = require('../src/stores/weekPlan.ts');
const { usePrefs } = require('../src/stores/prefs.ts');
const { useCookSession } = require('../src/stores/cookSession.ts');
const { useGenerationSession } = require('../src/stores/generationSession.ts');
const { useSwipeDeck } = require('../src/stores/swipeDeck.ts');
const stores = [useWeekPlan, usePrefs, useCookSession, useGenerationSession];
await Promise.all(stores.map(s => s.persist.rehydrate()));
const file = fileURLToPath(new URL('../src/features/more/MoreScreen.tsx', import.meta.url));
const signOut = screenCallback(file, 'handleSignOut');
const deleteAccount = screenCallback(file, 'deleteAccount');

const scenarios = [
  'success', 'serverFailure', 'sessionThrows', 'sessionReturnsError', 'sessionNull',
  'deleteSignOutReturnsError', 'deleteSignOutThrows',
  'ordinarySignOutReturnsError', 'ordinarySignOutThrows', 'ordinarySignOutSuccess',
  'appleCanceled', 'appleAuthorized', 'appleIdentityMismatch',
];
for (const scenario of scenarios) {
  const recipe = { id: 'recipe', title: 'Dinner' };
  await storage.setItem(StorageKeys.localOwner, 'A');
  await storage.setItem(StorageKeys.authMode, 'email');
  await storage.setItem(StorageKeys.onboardingShown, '1');
  useWeekPlan.getState().toggleSavedRecipe(recipe.id);
  useWeekPlan.getState().setEnergy('2026-12-10', 'after-work');
  usePrefs.getState().setPartnerName('Housemate');
  useCookSession.getState().setServings(recipe.id, 3);
  useCookSession.getState().setStepIndex(recipe.id, 2);
  useCookSession.getState().setStepTimer(recipe.id, 0, {
    status: 'paused',
    durationMs: 120000,
    remainingMs: 90000,
  });
  useGenerationSession.getState().setContext('private dinner context');
  useGenerationSession.getState().setProposals([recipe]);
  useSwipeDeck.getState().load([recipe]);
  queryClient.setQueryData(['private'], 'A');

  const storedBefore = stores.map(store => {
    const key = store.persist.getOptions().name;
    assert.ok(disk.has(key));
    return [key, disk.get(key)];
  });
  const ordinary = scenario.startsWith('ordinary');
  const apple = scenario.startsWith('apple');
  let failSignOut = scenario.includes('SignOut') && !scenario.endsWith('Success');
  const calls = [];
  const alerts = [];
  let route = null;
  let busy = false;
  const scope = {
    accountBusy: false, __DEV__: false, localAccount, clearAuthFlags, hasAppleIdentity,
    setAccountBusy: value => { busy = value; },
    confirm: (_title, _message, onConfirm) => { alerts.push({ onConfirm }); },
    Alert: { alert: (title, message, buttons) => alerts.push({ title, message, buttons }) },
    router: { replace: value => { route = value; } },
    requestAppleAuthorizationCode: async () => {
      calls.push('apple');
      return scenario === 'appleCanceled' ? { status: 'canceled' } : { status: 'ok', authorizationCode: 'code' };
    },
    supabase: {
      auth: {
        getSession: async () => {
          if (scenario === 'sessionThrows') throw Error('offline');
          if (scenario === 'sessionReturnsError') return { error: Error('offline') };
          const user = { app_metadata: { provider: apple ? 'apple' : 'email' } };
          return { data: { session: scenario === 'sessionNull' ? null : { user } } };
        },
        getUser: async () => {
          const user = { app_metadata: { provider: apple ? 'apple' : 'email' } };
          return { data: { user }, error: null };
        },
        signOut: async () => {
          calls.push('signOut');
          if (failSignOut && scenario.endsWith('Throws')) throw Error('offline');
          return { error: failSignOut ? Error('offline') : null };
        },
      },
      functions: { invoke: async (name, options) => {
        calls.push(name);
        assert.deepEqual(options.body, apple ? { appleAuthorizationCode: 'code' } : undefined);
        if (scenario === 'appleIdentityMismatch') {
          const err = Error('Edge Function returned a non-2xx status code');
          err.context = {
            json: async () => ({
              code: 'apple_identity_mismatch',
              message: 'Confirm with the Apple account linked to Qook.',
            }),
          };
          return { error: err };
        }
        return { error: scenario === 'serverFailure' ? Error('offline') : null };
      } },
    },
  };
  if (ordinary) {
    signOut(scope)();
    await alerts.shift().onConfirm();
  } else {
    deleteAccount(scope)();
    await alerts.shift().buttons.find(button => button.text === 'Delete').onPress();
  }

  const deleted = scenario === 'success' || scenario === 'appleAuthorized' || scenario.startsWith('deleteSignOut');
  const cleared = deleted || scenario === 'ordinarySignOutSuccess';
  assert.equal(busy, false);
  assert.deepEqual(useWeekPlan.getState().savedRecipeIds, cleared ? [] : [recipe.id]);
  assert.equal(Object.keys(useWeekPlan.getState().plan).length, cleared ? 0 : 1);
  assert.equal(usePrefs.getState().partnerName, cleared ? null : 'Housemate');
  assert.equal(useCookSession.getState().byRecipe[recipe.id]?.servings, cleared ? undefined : 3);
  assert.equal(useCookSession.getState().stepIndexByRecipe[recipe.id], cleared ? undefined : 2);
  assert.equal(
    useCookSession.getState().timersByRecipe[recipe.id]?.[0]?.status,
    cleared ? undefined : 'paused',
  );
  assert.equal(useGenerationSession.getState().context, cleared ? '' : 'private dinner context');
  assert.equal(useGenerationSession.getState().deck === null, cleared);
  assert.equal(useSwipeDeck.getState().recipes.length, cleared ? 0 : 1);
  assert.equal(queryClient.getQueryData(['private']), cleared ? undefined : 'A');
  for (const [key, value] of storedBefore) assert.equal(disk.get(key), cleared ? undefined : value);
  assert.equal(disk.get(StorageKeys.onboardingShown), '1');

  if (scenario.startsWith('deleteSignOut')) {
    assert.equal(route, null);
    assert.equal(disk.get(StorageKeys.authMode), 'email');
    assert.deepEqual(calls, ['delete-account', 'signOut']);
    assert.equal(alerts[0].title, 'Account deleted');
    failSignOut = false;
    await alerts.shift().buttons.find(button => button.text === 'Retry').onPress();
    assert.deepEqual(calls, ['delete-account', 'signOut', 'signOut']);
  } else {
    const expected = apple ? ['apple'] : [];
    if (deleted || scenario === 'serverFailure' || scenario === 'appleIdentityMismatch') expected.push('delete-account');
    if (ordinary || deleted) expected.push('signOut');
    assert.deepEqual(calls, expected);
  }
  assert.equal(route, cleared ? '/(auth)/sign-in' : null);
  assert.equal(disk.get(StorageKeys.authMode), cleared ? undefined : 'email');
  assert.equal(disk.get(StorageKeys.localOwner), cleared ? 'signed-out' : 'A');
  if (!cleared && scenario !== 'appleCanceled') {
    const alert = alerts.shift();
    assert.equal(alert.title, ordinary ? 'Could not sign out' : 'Could not delete');
    if (scenario === 'appleIdentityMismatch') {
      assert.equal(alert.message, 'Confirm with the Apple account linked to Qook.');
    }
  }
  assert.equal(alerts.length, 0);
  assert.equal(busy, false);
  await localAccount.clear();
  console.log('PASS: ' + scenario);
}
console.log(scenarios.length + ' offline cleanup scenarios passed.');
