import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

/**
 * Security headers, applied to every response.
 *
 * The Content-Security-Policy uses a per-request nonce for scripts instead
 * of 'unsafe-inline', so the one inline <script> we ship (the theme-flash
 * guard in app/layout.tsx) still runs, but any script an attacker manages
 * to inject some other way (a stored XSS in a field the app forgot to
 * escape, a compromised dependency, etc.) will not — the browser refuses
 * to execute inline/external script that doesn't carry the current nonce.
 * This is defense-in-depth: React already escapes all rendered content by
 * default, so there's no known injection point today, but CSP means a
 * future mistake (e.g. someone adding dangerouslySetInnerHTML for rich
 * text later) fails safe instead of becoming an actual XSS.
 */
function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // next/font injects inline @font-face <style> tags
    "img-src 'self' data: blob: https:", // cover images can live on Vercel Blob / any https host
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

function applySecurityHeaders(response: NextResponse, nonce: string) {
  response.headers.set("Content-Security-Policy", buildCsp(nonce));
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), interest-cohort=()"
  );
  // Only has effect over HTTPS (production); harmless over local HTTP dev.
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  );
  return response;
}

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const nonce = crypto.randomUUID().replace(/-/g, "");

  // Forward the nonce to Server Components via a request header so
  // app/layout.tsx can read it and stamp the inline script with it.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);

  const isPublicAdminPage =
    pathname === "/admin/login" || pathname === "/admin/register";

  if (pathname.startsWith("/admin") && !isPublicAdminPage && !req.auth) {
    const loginUrl = new URL("/admin/login", req.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), nonce);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  return applySecurityHeaders(response, nonce);
});

export const config = {
  // Run on every route (not just /admin) so every response gets the
  // security headers above; the admin-auth redirect logic still only
  // fires for /admin paths.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
