// Run separately: node scripts/verify-auth-completion.mjs
// Actual service functions/callback, transpiled without loading native modules.
import { compile, screenCallback } from "./native-verification.mjs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../", import.meta.url));
const source = await readFile(root + "src/services/supabase.ts", "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function service(name, end) {
  const part = source.slice(
    source.indexOf("export async function " + name),
    source.indexOf(end),
  );
  return compile(part.replace("export ", ""));
}
const signup = service(
  "signUpWithEmail",
  "export async function signInWithEmail",
);
const apple = service("signInWithApple", "export type EmailAuthResult");
for (const scenario of [
  "newPending",
  "newReady",
  "guestPending",
  "guestReady",
  "sessionError",
]) {
  const calls = [];
  const guest = scenario.startsWith("guest");
  const supabase = {
    auth: {
      getSession: async () => ({
        data: {
          session: guest
            ? { user: { id: "guest-id", is_anonymous: true } }
            : null,
        },
        error: scenario === "sessionError" ? Error("offline") : null,
      }),
      updateUser: async () => {
        calls.push("updateUser");
        return {
          data: {
            user: { id: "guest-id", is_anonymous: scenario === "guestPending" },
          },
          error: null,
        };
      },
      signUp: async () => {
        calls.push("signUp");
        return {
          data: {
            session:
              scenario === "newReady"
                ? { user: { is_anonymous: false } }
                : null,
          },
          error: null,
        };
      },
    },
  };
  const fn = () =>
    new AsyncFunction(
      "supabase",
      signup +
        ';return signUpWithEmail("fixture@example.invalid","password123");',
    )(supabase);
  if (scenario === "sessionError") {
    await assert.rejects(fn, /offline/);
    assert.deepEqual(calls, []);
  } else {
    assert.equal(
      await fn(),
      scenario.endsWith("Pending") ? "confirmation_required" : "ok",
    );
    assert.deepEqual(calls, [guest ? "updateUser" : "signUp"]);
  }
  console.log("PASS: " + scenario);
}
for (const code of [
  null,
  "identity_already_exists",
  "email_exists",
  "unexpected_failure",
  "over_request_rate_limit",
]) {
  const calls = [];
  const supabase = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "guest-id", is_anonymous: true } } },
        error: null,
      }),
      linkIdentity: async () => {
        calls.push("link");
        return { error: code ? { code } : null };
      },
      signInWithIdToken: async () => {
        calls.push("signIn");
        return { error: null };
      },
    },
  };
  const appleNative = {
    AppleAuthenticationScope: { FULL_NAME: "name", EMAIL: "email" },
    signInAsync: async () => ({ identityToken: "fixture" }),
  };
  const fn = () =>
    new AsyncFunction(
      "supabase",
      "AppleAuthentication",
      "makeNonce",
      "__DEV__",
      apple + ";return signInWithApple();",
    )(
      supabase,
      appleNative,
      async () => ({ raw: "raw", hashed: "hash" }),
      false,
    );
  if (code && !["identity_already_exists", "email_exists"].includes(code)) {
    await assert.rejects(fn, (e) => e.code === code);
    assert.deepEqual(calls, ["link"]);
  } else {
    assert.equal(await fn(), "ok");
    assert.deepEqual(calls, code ? ["link", "signIn"] : ["link"]);
  }
  console.log("PASS: Apple " + (code ?? "linked in place"));
}
const submit = screenCallback(root + "src/features/auth/EmailAuthScreen.tsx", "submit");
for (const result of ["confirmation_required", "ok"]) {
  const state = { busy: false, error: null, notice: null, mode: "signup", calls: [] };
  await submit({
    busy: false,
    email: "fixture@example.invalid",
    password: "password123",
    EMAIL_RE: /^\S+@\S+\.\S+$/,
    MIN_PASSWORD: 8,
    press() {},
    setError: (v) => (state.error = v),
    setNotice: (v) => (state.notice = v),
    setBusy: (v) => (state.busy = v),
    setMode: (v) => (state.mode = v),
    mode: "signup",
    signUpWithEmail: async () => result,
    signInWithEmail: () => assert.fail("unexpected sign-in"),
    completeSignIn: async (mode) => state.calls.push(mode),
    queryClient: { clear: () => state.calls.push("clear") },
    router: { replace: () => state.calls.push("navigate") },
    __DEV__: false,
    authErrorMessage: (error) => { throw error; },
  })();
  if (result === "confirmation_required") {
    assert.deepEqual(state.calls, []);
    assert.equal(state.busy, false);
    assert.equal(state.mode, "signin");
    assert.equal(state.error, null);
    assert.match(state.notice, /Check your email/);
  } else assert.deepEqual(state.calls, ["email", "clear", "navigate"]);
  console.log("PASS: email submit " + result);
}
console.log("12 offline auth scenarios passed.");
