import { describe, expect, test } from 'bun:test';
import {
  isUserPreferencesSynced,
  markUserPreferencesSynced,
  resetUserPreferencesSync,
} from './userPreferencesSyncState';

describe('userPreferencesSyncState', () => {
  test('skips redundant syncs for unchanged payload and re-syncs on change, account switch, or reset', () => {
    resetUserPreferencesSync();
    const rowA = { household_size: 2, avoid_ingredients: ['peanut'] };
    const rowB = { household_size: 2, avoid_ingredients: ['peanut', 'shellfish'] };

    expect(isUserPreferencesSynced('u1', rowA)).toBe(false);
    markUserPreferencesSynced('u1', rowA);
    expect(isUserPreferencesSynced('u1', { household_size: 2, avoid_ingredients: ['peanut'] })).toBe(true);
    expect(isUserPreferencesSynced('u1', rowB)).toBe(false);
    expect(isUserPreferencesSynced('u2', rowA)).toBe(false);

    resetUserPreferencesSync();
    expect(isUserPreferencesSynced('u1', rowA)).toBe(false);
  });
});
