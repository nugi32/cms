import { auth } from "./auth";
import { findAdminByEmail } from "./admins";

/**
 * Admin session helpers shared by every mutating surface (server actions +
 * the /api/cors and /api/jwt-clients config routes).
 *
 * IMPORTANT: sessions are JWT cookies. A cookie alone says "this token was
 * signed by us and hasn't expired" — it does NOT know that the admin behind
 * it was deleted (removeAdminAction / deleteAdmin). Without the DB check
 * below, a removed admin keeps full write access until their cookie's
 * natural expiry. So every admin-only path must re-verify membership.
 */
export async function getAdminSession() {
  const session = await auth();
  if (!session?.user?.email) return null;

  // Revocation check: the email must still exist in the admins collection.
  // If the database is unreachable this throws — failing closed (no admin
  // access) is the right behaviour for mutating endpoints.
  const admin = await findAdminByEmail(session.user.email.toLowerCase());
  if (!admin) return null;

  return session;
}

/**
 * Same-origin check for the admin config routes. Browsers attach an Origin
 * header to every POST/DELETE/XHR (including cross-origin form posts), so a
 * request that carries an Origin different from this host is by definition
 * CSRF and is rejected. Non-browser callers (curl, server-side code) send
 * no Origin and are handled by the session check instead.
 *
 * This is defense-in-depth on top of the session cookie's SameSite=Lax
 * default: if the cookie config is ever changed (e.g. sameSite:"none" for
 * an embedded admin), these routes stay protected.
 */
export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}
