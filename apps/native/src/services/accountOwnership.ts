// A missing owner is possible on installations that predate account tracking.
// Only the session restored at startup can claim those existing local records.
export function createAccountOwnership(
  storage: {
    readOwner: () => Promise<string | null>;
    writeOwner: (id: string) => Promise<void>;
  },
  clearLocalData: () => Promise<void>,
) {
  // Startup, sign-in and logout all change the same stores and owner marker.
  let requests = new AbortController();
  async function reset() {
    requests.abort();
    requests = new AbortController();
    await clearLocalData();
  }
  let pending = Promise.resolve();
  function serialize(action: () => Promise<void>) {
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  }

  return {
    get signal() {
      return requests.signal;
    },
    prepare(userId: string | null, entry: 'sign-in' | 'restore' | 'onboarding' = 'sign-in') {
      return serialize(async () => {
        const owner = await storage.readOwner();
        if (!userId) {
          // Remember an unowned signed-out install before interactive login.
          if (owner === null) {
            if (entry === 'onboarding') {
              await reset();
              await storage.writeOwner('onboarding');
            } else {
              await storage.writeOwner('signed-out');
            }
          }
          return;
        }
        if (owner === userId) return;
        const restoredLegacySession = owner === null && entry === 'restore';
        if (!restoredLegacySession && owner !== 'onboarding') await reset();
        await storage.writeOwner(userId);
      });
    },
    clear() {
      return serialize(async () => {
        // An interrupted cleanup must be retried even if the same user returns.
        try {
          await storage.writeOwner('signed-out');
        } finally {
          await reset();
        }
      });
    },
    async assertOwner(userId: string) {
      await pending;
      if (await storage.readOwner() !== userId) throw new Error('sign_in_required');
    },
  };
}
