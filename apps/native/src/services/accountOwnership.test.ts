import { expect, test } from 'bun:test';
import { createAccountOwnership } from './accountOwnership';

function fixture(initialOwner: string | null) {
  let owner = initialOwner;
  const events: string[] = [];
  const disk = new Map([['plan', 'saved dinner'], ['prefs', 'private tastes']]);
  const memory = new Map(disk);
  const storage = {
    readOwner: async () => owner,
    writeOwner: async (id: string) => {
      events.push('owner=' + id);
      owner = id;
    },
  };
  const reload = () => createAccountOwnership(storage, async () => {
    memory.clear();
    await Promise.resolve();
    disk.clear();
    events.push('cleared');
  });
  return { account: reload(), reload, disk, memory, events };
}

test('sign-out clears local data and releases its owner', async () => {
  const { account, disk, memory, events } = fixture('A');
  const previousRequests = account.signal;
  await account.clear();
  expect(previousRequests.aborted).toBe(true);
  expect(account.signal.aborted).toBe(false);
  expect(memory.size).toBe(0);
  expect(disk.size).toBe(0);
  expect(events).toEqual(['owner=signed-out', 'cleared']);
});

test('after session expiry a different account waits for cleanup before proceeding', async () => {
  const { account, disk, memory, events } = fixture('A');
  await account.prepare(null, 'restore');
  await account.prepare('B');
  await account.assertOwner('B');
  expect(memory.get('prefs')).toBeUndefined();
  expect(disk.get('plan')).toBeUndefined();
  expect(events).toEqual(['cleared', 'owner=B']);
});

test('restoring or signing back into the same account preserves its data', async () => {
  const { account, reload, disk, memory, events } = fixture('A');
  await account.prepare(null, 'restore');
  await account.prepare('A');
  await reload().prepare('A', 'restore');
  expect(events).toEqual([]);
  expect(memory.get('prefs')).toBe('private tastes');
  expect(disk.get('plan')).toBe('saved dinner');
});

test('only a restored legacy session can claim unlabelled data', async () => {
  const restored = fixture(null);
  await restored.account.prepare('A', 'restore');
  expect(restored.events).toEqual(['owner=A']);
  const other = fixture(null);
  await other.account.prepare(null, 'restore');
  await other.account.prepare('B', 'restore');
  expect(other.disk.size).toBe(0);
});

test('first sign-in keeps preferences selected during fresh onboarding', async () => {
  const fresh = fixture(null);
  await fresh.account.prepare(null, 'onboarding');
  fresh.disk.set('prefs', 'new tastes');
  await fresh.account.prepare('A');
  expect(fresh.disk.get('prefs')).toBe('new tastes');
});

test('preference uploads reject an identity that does not own the local stores', async () => {
  const { account } = fixture('A');
  expect(await account.assertOwner('B').then(() => true, () => false)).toBe(false);
});

test('failed cleanup blocks the incoming account until cleanup succeeds', async () => {
  let owner = 'A';
  let attempts = 0;
  const account = createAccountOwnership({
    readOwner: async () => owner,
    writeOwner: async id => { owner = id; },
  }, async () => {
    if (++attempts === 1) throw new Error('storage unavailable');
  });
  expect(await account.prepare('B').then(() => true, () => false)).toBe(false);
  expect(owner).toBe('A');
  expect(await account.assertOwner('B').then(() => true, () => false)).toBe(false);
  await account.prepare('B');
  expect(attempts).toBe(2);
  expect(owner).toBe('B');
});
