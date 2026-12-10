// Simulates the ID token in a trusted token-endpoint response for offline tests.
export function exchangeIdToken(overrides: Record<string, unknown> = {}): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const header = encode({ alg: "RS256", kid: "test" });
  const payload = encode({
    iss: "https://appleid.apple.com",
    aud: "com.kata.qook",
    sub: "linked-sub",
    exp: Math.floor(Date.now() / 1000) + 300,
    ...overrides,
  });
  return `${header}.${payload}.c2ln`;
}

export async function generateTestKeyPair(): Promise<{
  publicKey: CryptoKey;
  privateKeyPem: string;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let bin = "";
  for (let i = 0; i < pkcs8.length; i++) bin += String.fromCharCode(pkcs8[i]);
  const b64 = btoa(bin);
  const lines = b64.match(/.{1,64}/g)?.join("\n") ?? b64;
  return {
    publicKey: pair.publicKey,
    privateKeyPem: `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----`,
  };
}
