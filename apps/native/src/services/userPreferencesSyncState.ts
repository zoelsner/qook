// Tracks the last preference snapshot successfully synced for a given userId,
// avoiding an unconditional blocking POST /user_preferences before every deal.
// Cleared on sign-out / account switch via `localAccount`.

let lastSynced: { userId: string; fingerprint: string } | null = null;

export function isUserPreferencesSynced(userId: string, row: unknown): boolean {
  if (!lastSynced || lastSynced.userId !== userId) return false;
  return lastSynced.fingerprint === JSON.stringify(row);
}

export function markUserPreferencesSynced(userId: string, row: unknown): void {
  lastSynced = { userId, fingerprint: JSON.stringify(row) };
}

export function resetUserPreferencesSync(): void {
  lastSynced = null;
}
