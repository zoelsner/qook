import {
  handleDeleteAccount,
  userHasAppleIdentity,
  type DeleteAccountDeps,
  type DeleteAccountUser,
} from "./handler.ts";
import { exchangeIdToken, generateTestKeyPair } from "../_shared/appleRevoke.fixtures.ts";
import { revokeAppleAuthorizationCode, type AppleRevokeConfig } from "../_shared/appleRevoke.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

const dummyConfig: AppleRevokeConfig = {
  teamId: "TEAM123456",
  keyId: "KEY1234567",
  privateKeyPem: "PEM",
  clientId: "com.kata.qook",
};

function makeDeps(overrides: Partial<DeleteAccountDeps> = {}): DeleteAccountDeps {
  return {
    authenticate: async () => ({ id: "user-1", app_metadata: { provider: "email" } }),
    getAppleConfig: () => dummyConfig,
    revokeApple: async () => {},
    deleteUser: async () => ({ error: null }),
    ...overrides,
  };
}

Deno.test("userHasAppleIdentity detects identities, provider, and providers array", () => {
  assert(userHasAppleIdentity({ id: "1", identities: [{ provider: "apple" }] }), "identities");
  assert(userHasAppleIdentity({ id: "2", app_metadata: { provider: "apple" } }), "provider");
  assert(
    userHasAppleIdentity({ id: "3", app_metadata: { providers: ["email", "apple"] } }),
    "providers array",
  );
  assert(
    !userHasAppleIdentity({ id: "4", app_metadata: { provider: "email", providers: ["email"] } }),
    "email only",
  );
});

Deno.test("email user deletes directly without Apple revocation", async () => {
  let revoked = false;
  let deletedId = "";
  const res = await handleDeleteAccount(
    new Request("https://example.com/delete-account", { method: "POST" }),
    makeDeps({
      getAppleConfig: () => null, // email deletion works even without Apple secrets
      revokeApple: async () => {
        revoked = true;
      },
      deleteUser: async (id) => {
        deletedId = id;
        return { error: null };
      },
    }),
  );
  assert(res.status === 200, "returns 200");
  assert(!revoked, "does not call revokeApple for email user");
  assert(deletedId === "user-1", "deletes user");
});

async function deleteWithExchange(
  idToken: unknown,
  identities: NonNullable<DeleteAccountUser["identities"]>,
) {
  const calls: string[] = [];
  const { privateKeyPem } = await generateTestKeyPair();
  const res = await handleDeleteAccount(
    new Request("https://example.com/delete-account", {
      method: "POST",
      body: JSON.stringify({ appleAuthorizationCode: "fresh-code" }),
    }),
    makeDeps({
      authenticate: async () => ({
        id: "qook-user",
        app_metadata: { providers: ["email", "apple"] },
        identities,
      }),
      getAppleConfig: () => ({ ...dummyConfig, privateKeyPem, clientId: "configured.client" }),
      revokeApple: (params) => revokeAppleAuthorizationCode({
        ...params,
        fetcher: async (input, init) => {
          const path = new URL(String(input)).pathname;
          calls.push(path);
          assert(init?.redirect === "error", "direct Apple connection required");
          if (path === "/auth/token") {
            return Response.json({ id_token: idToken, refresh_token: "apple-refresh" });
          }
          assert(path === "/auth/revoke", "expected revocation");
          return new Response(null, { status: 200 });
        },
      }),
      deleteUser: async (id) => {
        calls.push(`delete:${id}`);
        return { error: null };
      },
    }),
  );
  return { res, calls };
}

const claims = { aud: "configured.client" };
const appleIdentity = { provider: "apple", id: "fallback-id", identity_data: { sub: "linked-sub" } };

Deno.test("matching Apple subject revokes then deletes, including the legacy identity.id fallback", async () => {
  for (const identity of [appleIdentity, { provider: "apple", id: "linked-sub" }]) {
    const { res, calls } = await deleteWithExchange(exchangeIdToken(claims), [identity]);
    assert(res.status === 200, "returns 200");
    assert(calls.join(",") === "/auth/token,/auth/revoke,delete:qook-user", "revokes before delete");
  }
});

Deno.test("subject mismatch stops after exchange even if a different provider matches", async () => {
  const { res, calls } = await deleteWithExchange(exchangeIdToken({ ...claims, sub: "fallback-id" }), [
    { provider: "email", identity_data: { sub: "fallback-id" } },
    appleIdentity,
  ]);
  assert(res.status === 403 && (await res.json()).code === "apple_identity_mismatch", "typed 403");
  assert(calls.join(",") === "/auth/token", "only exchanges the code");
});

for (const [label, token] of Object.entries({
  missing: undefined,
  malformed: "bad-token",
  "invalid JSON": "e30.ew.c2ln",
  "missing signature": exchangeIdToken(claims).replace(/\.[^.]+$/, "."),
  "wrong issuer": exchangeIdToken({ ...claims, iss: "https://example.com" }),
  "wrong audience": exchangeIdToken(),
  "missing subject": exchangeIdToken({ ...claims, sub: undefined }),
  expired: exchangeIdToken({ ...claims, exp: 1 }),
})) {
  Deno.test(`Apple ID token with ${label} rejects before revoke and delete`, async () => {
    const { res, calls } = await deleteWithExchange(token, [appleIdentity]);
    assert(res.status === 400 && (await res.json()).code === "invalid_apple_id_token", "typed 400");
    assert(calls.join(",") === "/auth/token", "only exchanges the code");
  });
}

Deno.test("Apple metadata without a linked subject rejects before Apple exchange or deletion", async () => {
  const { res, calls } = await deleteWithExchange(exchangeIdToken(claims), []);
  assert(res.status === 403 && (await res.json()).code === "apple_identity_unavailable", "typed 403");
  assert(calls.length === 0, "no side effects");
});

Deno.test("Apple user without authorizationCode gets 400 and user is NOT deleted", async () => {
  let deleted = false;
  const res = await handleDeleteAccount(
    new Request("https://example.com/delete-account", { method: "POST" }),
    makeDeps({
      authenticate: async () => ({
        id: "apple-user",
        app_metadata: { provider: "apple" },
      }),
      deleteUser: async () => {
        deleted = true;
        return { error: null };
      },
    }),
  );
  assert(res.status === 400, "returns 400");
  assert(!deleted, "does not delete without Apple confirmation code");
});

Deno.test("Apple revocation failure fails closed and does NOT delete user", async () => {
  let deleted = false;
  const res = await handleDeleteAccount(
    new Request("https://example.com/delete-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appleAuthorizationCode: "bad-code" }),
    }),
    makeDeps({
      authenticate: async () => ({
        id: "apple-user",
        identities: [appleIdentity],
      }),
      revokeApple: async () => {
        throw new Error("apple_token_revoke_failed:400");
      },
      deleteUser: async () => {
        deleted = true;
        return { error: null };
      },
    }),
  );
  assert(res.status === 500, "returns 500");
  assert(!deleted, "does not delete when Apple revocation fails");
});

Deno.test("Apple user fails closed when Apple secrets are not configured", async () => {
  let deleted = false;
  const res = await handleDeleteAccount(
    new Request("https://example.com/delete-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appleAuthorizationCode: "code" }),
    }),
    makeDeps({
      authenticate: async () => ({
        id: "apple-user",
        app_metadata: { provider: "apple" },
      }),
      getAppleConfig: () => null,
      deleteUser: async () => {
        deleted = true;
        return { error: null };
      },
    }),
  );
  assert(res.status === 500, "returns 500 when secrets missing");
  assert(!deleted, "does not delete when Apple revocation cannot run");
});
