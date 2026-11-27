import { NextRequest, NextResponse } from "next/server";
import { isOriginAllowed, normalizeOrigin } from "./cors";
import { findActiveClient } from "./api-clients";
import { getJwtSecret, isApiJwtEnabled, verifyJwt } from "./jwt";

/**
 * Shared by every PUBLIC read route under app/api/ (generic + hand-written).
 *
 * Two independent layers:
 *   1. CORS  — tells BROWSERS which origins may read the response.
 *              Anyone using curl / a server ignores it.
 *   2. JWT   — (optional, API_JWT_ENABLED=true in .env) the request must
 *              carry `Authorization: Bearer <token>` issued from
 *              /admin/api-clients. This is what actually keeps unknown
 *              callers out.
 *
 * When adding a new public route, do both:
 *   const denied = await guardApi(req);  if (denied) return denied;
 *   ...
 *   return applyCorsHeaders(req, NextResponse.json(...));
 */

export async function applyCorsHeaders(req: NextRequest, response: NextResponse) {
  const origin = req.headers.get("origin");
  if (!origin || !(await isOriginAllowed(origin))) {
    return response;
  }

  // No Access-Control-Allow-Credentials here: this is a public, read-only
  // API (the bearer token travels in a header, never a cookie), so there's
  // nothing to gain from allowing credentialed requests - omitting it means
  // the browser will never attach cookies to cross-origin requests here.
  response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.headers.set("Vary", "Origin");
  return response;
}

async function reject(
  req: NextRequest,
  status: number,
  error: string,
  extraHeaders: Record<string, string> = {}
) {
  const response = NextResponse.json({ error }, { status, headers: extraHeaders });
  // Attach CORS headers to the error too, otherwise a browser frontend sees
  // an opaque "CORS error" instead of the real 401/403. If even that lookup
  // fails (database asleep), just return the bare error.
  try {
    return await applyCorsHeaders(req, response);
  } catch {
    return response;
  }
}

/**
 * Returns a ready-made error response if the request must be blocked, or
 * `null` if it may proceed. Always `null` when API_JWT_ENABLED is off.
 * Fails CLOSED: any unexpected problem blocks the request.
 */
export async function guardApi(req: NextRequest): Promise<NextResponse | null> {
  if (!isApiJwtEnabled()) return null;

  const secret = getJwtSecret();
  if (!secret) {
    console.error(
      "[api-guard] API_JWT_ENABLED=true but API_JWT_SECRET is missing or shorter than 32 characters."
    );
    return reject(req, 500, "API authentication is not configured.");
  }

  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  const challenge = { "WWW-Authenticate": 'Bearer realm="cms-api"' };
  if (!bearer) {
    return reject(req, 401, "Missing bearer token.", challenge);
  }

  const result = verifyJwt(bearer[1], secret);
  if (!result.ok) {
    return reject(req, 401, "Invalid or expired token.", challenge);
  }
  const { payload } = result;

  // The public site (app/(site)) calls this API from the server side with a
  // short-lived internal token (see lib/api.ts) so it keeps working.
  if (payload.typ === "internal") return null;

  try {
    const client = await findActiveClient(payload.sub);
    if (!client || client.jti !== payload.jti) {
      return reject(req, 401, "Invalid or expired token.", challenge);
    }

    // Optional origin binding. Only browsers send Origin, so server-side
    // callers (no Origin header) are not affected by it.
    const origin = req.headers.get("origin");
    if (client.origin && origin && normalizeOrigin(origin) !== client.origin) {
      return reject(req, 403, "This token is not allowed for this origin.");
    }
  } catch (error) {
    console.error("[api-guard] client lookup failed:", error);
    return reject(req, 503, "Service temporarily unavailable.");
  }

  return null;
}
