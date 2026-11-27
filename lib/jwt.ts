import { createHmac, timingSafeEqual } from "node:crypto";
import { envFlag } from "./env";

/**
 * Minimal HS256 JWT sign/verify built on node:crypto (no extra dependency).
 *
 * Deliberately narrow: only HS256 is ever accepted (the header's `alg` is
 * checked, never trusted to pick the algorithm), signatures are compared in
 * constant time, and `iss` / `aud` / `exp` are always validated.
 */
export const JWT_ISSUER = "headless-cms";
export const JWT_AUDIENCE = "cms-api";

const MAX_TOKEN_LENGTH = 4096;
const MIN_SECRET_LENGTH = 32;

/** API_JWT_ENABLED in .env — the single on/off switch for API token auth. */
export function isApiJwtEnabled(): boolean {
  return envFlag("API_JWT_ENABLED", false);
}

/** API_JWT_SECRET, or null if it's missing / too short to be safe. */
export function getJwtSecret(): string | null {
  const secret = process.env.API_JWT_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export interface ApiJwtPayload {
  iss: string;
  aud: string;
  /** API client id (or "internal" for the site's own server-side calls) */
  sub: string;
  /** Token id — must match the one stored for the client, so tokens can be revoked */
  jti: string;
  iat: number;
  /** Unix seconds. Omitted for tokens that never expire. */
  exp?: number;
  /** "client" (default) or "internal" */
  typ?: "client" | "internal";
}

export type VerifyResult =
  | { ok: true; payload: ApiJwtPayload }
  | { ok: false; reason: string };

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function hmac(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

export function signJwt(
  payload: Omit<ApiJwtPayload, "iss" | "aud" | "iat"> & { iat?: number },
  secret: string
): string {
  const full: ApiJwtPayload = {
    iat: Math.floor(Date.now() / 1000),
    ...payload,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
  };
  const header = b64urlJson({ alg: "HS256", typ: "JWT" });
  const body = b64urlJson(full);
  const signature = hmac(`${header}.${body}`, secret).toString("base64url");
  return `${header}.${body}.${signature}`;
}

export function verifyJwt(token: string, secret: string): VerifyResult {
  if (!token || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "malformed" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [headerB64, bodyB64, sigB64] = parts;

  let header: any;
  let payload: any;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  // Never let the token choose the algorithm ("alg: none" / RS->HS confusion).
  if (header?.alg !== "HS256") return { ok: false, reason: "bad_alg" };

  const expected = hmac(`${headerB64}.${bodyB64}`, secret);
  const actual = Buffer.from(sigB64, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: "bad_signature" };
  }

  if (!payload || typeof payload !== "object") {
    return { ok: false, reason: "malformed" };
  }
  if (payload.iss !== JWT_ISSUER || payload.aud !== JWT_AUDIENCE) {
    return { ok: false, reason: "bad_claims" };
  }
  if (typeof payload.sub !== "string" || typeof payload.jti !== "string") {
    return { ok: false, reason: "bad_claims" };
  }
  if (payload.exp !== undefined) {
    if (typeof payload.exp !== "number") return { ok: false, reason: "bad_claims" };
    if (Math.floor(Date.now() / 1000) >= payload.exp) {
      return { ok: false, reason: "expired" };
    }
  }

  return { ok: true, payload: payload as ApiJwtPayload };
}

/** Constant-time string comparison for shared secrets (keepalive key etc.). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
