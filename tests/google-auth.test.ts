import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { buildAuthUrl, newOAuthSecrets, verifyIdToken } from "@/lib/auth/google";
import { findStaffForGoogle } from "@/server/services/auth";
import { setStaffActive } from "@/server/services/settings";
import { POST as cronPOST } from "@/app/api/cron/reminders/route";
import { makeClinic, resetDb } from "./helpers";

// A local RSA key stands in for Google's signing key.
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
const getKeys = async () => [jwk];
const CLIENT = "client-123.apps.googleusercontent.com";

function token(claims: Record<string, unknown>, kid = "test-key") {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = enc({ alg: "RS256", kid, typ: "JWT" });
  const body = enc(claims);
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}
const now = Math.floor(Date.now() / 1000);
const good = { iss: "https://accounts.google.com", aud: CLIENT, exp: now + 600, nonce: "n1", email: "Dr.Arjun@Example.com", email_verified: true, sub: "42", hd: "houseoftech.ai" };

describe("Google ID token verification", () => {
  it("accepts a valid token and normalises the email", async () => {
    const id = await verifyIdToken(token(good), { clientId: CLIENT, nonce: "n1", getKeys });
    expect(id.email).toBe("dr.arjun@example.com");
  });

  it("rejects tampered, foreign, expired, replayed or unverified tokens", async () => {
    const opts = { clientId: CLIENT, nonce: "n1", getKeys };
    const t = token(good);
    const tampered = t.split(".").map((p, i) => (i === 1 ? Buffer.from(JSON.stringify({ ...good, email: "evil@x.com" })).toString("base64url") : p)).join(".");
    await expect(verifyIdToken(tampered, opts)).rejects.toThrow(/signature/);
    await expect(verifyIdToken(token({ ...good, aud: "other-app" }), opts)).rejects.toThrow(/another app/);
    await expect(verifyIdToken(token({ ...good, exp: now - 3600 }), opts)).rejects.toThrow(/expired/);
    await expect(verifyIdToken(token({ ...good, nonce: "old" }), opts)).rejects.toThrow(/Nonce/);
    await expect(verifyIdToken(token({ ...good, email_verified: false }), opts)).rejects.toThrow(/verified/);
    await expect(verifyIdToken(token({ ...good, iss: "https://evil.example" }), opts)).rejects.toThrow(/issuer/);
    await expect(verifyIdToken(token(good, "unknown"), opts)).rejects.toThrow(/key/);
    await expect(verifyIdToken(token({ ...good, hd: "gmail.com" }), { ...opts, allowedDomain: "houseoftech.ai" })).rejects.toThrow(/not allowed/);
  });

  it("builds a PKCE authorization URL", () => {
    const s = newOAuthSecrets();
    const url = new URL(buildAuthUrl({ clientId: CLIENT, redirectUri: "https://x/cb", state: s.state, nonce: s.nonce, challenge: s.challenge }));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(s.challenge).not.toBe(s.verifier);
  });
});

describe("Google sign-in account matching", () => {
  beforeEach(resetDb);

  it("signs in only existing active staff, never creates accounts", async () => {
    const c = await makeClinic("A");
    expect(await findStaffForGoogle(c.users.receptionist.email.toUpperCase())).toMatchObject({ id: c.users.receptionist.id });
    expect(await findStaffForGoogle("stranger@gmail.com")).toBeNull();
    await setStaffActive(c.asAdmin, { userId: c.users.receptionist.id, isActive: false });
    expect(await findStaffForGoogle(c.users.receptionist.email)).toBeNull();
    expect(await db.user.count({ where: { email: "stranger@gmail.com" } })).toBe(0);
  });
});

describe("cron reminders endpoint", () => {
  const prev = process.env.CRON_SECRET;
  beforeEach(resetDb);
  afterEach(() => {
    process.env.CRON_SECRET = prev;
  });

  it("is off without a secret and requires the bearer token", async () => {
    delete process.env.CRON_SECRET;
    expect((await cronPOST(new Request("http://x/api/cron/reminders", { method: "POST" }))).status).toBe(404);
    process.env.CRON_SECRET = "s3cret";
    expect((await cronPOST(new Request("http://x", { method: "POST", headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    await makeClinic("A");
    const ok = await cronPOST(new Request("http://x", { method: "POST", headers: { authorization: "Bearer s3cret" } }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).results).toHaveLength(1);
  });
});
