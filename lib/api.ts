import { getJwtSecret, isApiJwtEnabled, signJwt } from "./jwt";

/**
 * The public site pages fetch through the REST API (not directly through
 * cms-service), so this is the one place that knows the base URL.
 *
 * Set NEXT_PUBLIC_SITE_URL in .env.local for production / any host other
 * than localhost:3000.
 */
const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

/**
 * When API_JWT_ENABLED=true the API rejects callers without a token — and
 * that includes this site calling its own API. So we mint a short-lived
 * "internal" token here (server-side only; it never reaches the browser).
 *
 * The token is deterministic inside a 5-minute window (same iat/exp for
 * every call in that window) so the Authorization header is identical from
 * request to request and Next's fetch cache (`revalidate`) keeps working.
 */
const INTERNAL_BUCKET_SEC = 300;

function internalAuthHeaders(): Record<string, string> {
  if (!isApiJwtEnabled()) return {};
  const secret = getJwtSecret();
  if (!secret) return {}; // the guard will report the misconfiguration

  const now = Math.floor(Date.now() / 1000);
  const iat = now - (now % INTERNAL_BUCKET_SEC);
  const token = signJwt(
    {
      sub: "internal",
      jti: "internal",
      typ: "internal",
      iat,
      exp: iat + INTERNAL_BUCKET_SEC * 2,
    },
    secret
  );
  return { Authorization: `Bearer ${token}` };
}

export async function apiGetCollection(
  collection: string,
  filters: Record<string, string> = {}
): Promise<any[]> {
  const qs = new URLSearchParams(filters).toString();
  const path = `${BASE_URL}/api/${encodeURIComponent(collection)}${qs ? `?${qs}` : ""}`;
  const res = await fetch(path, {
    headers: internalAuthHeaders(),
    next: { revalidate: 30 },
  });
  if (!res.ok) return [];
  const json = await res.json();
  return json.data ?? [];
}

export async function apiGetItem(
  collection: string,
  id: string
): Promise<any | null> {
  if (!id) return null;
  const path = `${BASE_URL}/api/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`;
  const res = await fetch(path, {
    headers: internalAuthHeaders(),
    next: { revalidate: 30 },
  });
  if (!res.ok) return null;
  const json = await res.json();
  return json.data ?? null;
}
