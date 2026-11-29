import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";

/**
 * "Sign in with Google" for staff, without extra dependencies.
 * Authorization-code flow with PKCE, state and nonce. The ID token's RS256 signature is checked against
 * Google's published keys, then iss / aud / exp / nonce / email_verified (and optionally the hosted domain).
 * Google only proves the email: the person must already be an active staff member added by the Clinic Admin.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["accounts.google.com", "https://accounts.google.com"];

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, allowedDomain: process.env.GOOGLE_ALLOWED_DOMAIN || null };
}

export const isGoogleEnabled = () => googleConfig() !== null;

const b64url = (buf: Buffer) => buf.toString("base64url");

export function newOAuthSecrets() {
  const verifier = b64url(randomBytes(32));
  return {
    state: b64url(randomBytes(24)),
    nonce: b64url(randomBytes(24)),
    verifier,
    challenge: b64url(createHash("sha256").update(verifier).digest()),
  };
}

export function buildAuthUrl(opts: { clientId: string; redirectUri: string; state: string; nonce: string; challenge: string; hd?: string | null }) {
  const u = new URL(AUTH_URL);
  u.searchParams.set("client_id", opts.clientId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", opts.state);
  u.searchParams.set("nonce", opts.nonce);
  u.searchParams.set("code_challenge", opts.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  if (opts.hd) u.searchParams.set("hd", opts.hd);
  return u.toString();
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function exchangeCode(opts: { code: string; verifier: string; redirectUri: string; clientId: string; clientSecret: string }) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: opts.code,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      redirect_uri: opts.redirectUri,
      grant_type: "authorization_code",
      code_verifier: opts.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const json = (await res.json()) as { id_token?: string };
  if (!json.id_token) throw new Error("Google did not return an ID token");
  return json.id_token;
}

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { keys: Jwk[]; at: number } | null = null;

async function googleKeys(): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error("Could not load Google signing keys");
  const json = (await res.json()) as { keys: Jwk[] };
  jwksCache = { keys: json.keys, at: Date.now() };
  return json.keys;
}

export type GoogleIdentity = { email: string; name: string | null; hd: string | null; sub: string };

/** Verifies a Google ID token. `getKeys` is injectable for tests. */
export async function verifyIdToken(
  idToken: string,
  opts: { clientId: string; nonce: string; allowedDomain?: string | null; now?: number; getKeys?: () => Promise<Jwk[]> },
): Promise<GoogleIdentity> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed ID token");
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(h, "base64url").toString()) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") throw new Error("Unexpected token algorithm");
  const keys = await (opts.getKeys ?? googleKeys)();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("Unknown signing key");
  const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!ok) throw new Error("Invalid token signature");

  const claims = JSON.parse(Buffer.from(p, "base64url").toString()) as Record<string, unknown>;
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (!ISSUERS.includes(String(claims.iss))) throw new Error("Wrong issuer");
  if (claims.aud !== opts.clientId) throw new Error("Token is for another app");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new Error("Token expired");
  if (claims.nonce !== opts.nonce) throw new Error("Nonce mismatch");
  if (claims.email_verified !== true || typeof claims.email !== "string") throw new Error("Google email is not verified");
  const hd = typeof claims.hd === "string" ? claims.hd : null;
  if (opts.allowedDomain && hd !== opts.allowedDomain) throw new Error("This Google account is not allowed");
  return { email: claims.email.toLowerCase(), name: typeof claims.name === "string" ? claims.name : null, hd, sub: String(claims.sub) };
}

export const GOOGLE_COOKIE = "recare_google_oauth";

/** Public origin used for the OAuth redirect URI. Set APP_URL behind proxies / custom domains. */
export function appOrigin(requestOrigin: string) {
  return process.env.APP_URL?.replace(/\/$/, "") || requestOrigin;
}
