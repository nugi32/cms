import { NextResponse } from "next/server";
import { getAdminSession, isSameOriginRequest } from "@/lib/session";
import {
  createApiClient,
  deleteApiClient,
  listApiClients,
} from "@/lib/api-clients";
import { getJwtSecret, isApiJwtEnabled } from "@/lib/jwt";

/**
 * Admin-only: manage the frontends (API clients) that are allowed to read
 * the public API when API_JWT_ENABLED=true.
 *
 * Like /api/cors, this is configuration, not part of the public data API:
 * every method needs an authenticated admin session and it sets no
 * Access-Control-Allow-* headers (same-origin use from the admin UI only).
 *
 * NOTE: because this path is a static route it wins over /api/[collection],
 * so don't name a CMS collection "jwt-clients".
 */
// Same three-layer guard as /api/cors: valid cookie + still an admin in the
// DB (revocation) + same-origin (CSRF defense-in-depth).
async function requireAdmin(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Cross-origin requests are not allowed." },
      { status: 403 }
    );
  }
  const session = await getAdminSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

function status() {
  return {
    jwtEnabled: isApiJwtEnabled(),
    secretConfigured: getJwtSecret() !== null,
  };
}

export async function GET(request: Request) {
  const unauthorized = await requireAdmin(request);
  if (unauthorized) return unauthorized;

  const clients = await listApiClients();
  return NextResponse.json({ clients, ...status() });
}

export async function POST(request: Request) {
  const unauthorized = await requireAdmin(request);
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => ({}));
  const name = typeof body?.name === "string" ? body.name : "";
  const origin = typeof body?.origin === "string" ? body.origin : "";
  const expiresInDays =
    body?.expiresInDays === undefined || body?.expiresInDays === ""
      ? undefined
      : Number(body.expiresInDays);

  try {
    const { client, token } = await createApiClient({ name, origin, expiresInDays });
    const clients = await listApiClients();
    // `token` is returned exactly once and never stored — only its id is kept.
    return NextResponse.json(
      { success: true, client, token, clients, ...status() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unable to create client.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  const unauthorized = await requireAdmin(request);
  if (unauthorized) return unauthorized;

  const body = await request.json().catch(() => ({}));
  const id = typeof body?.id === "string" ? body.id : "";

  const removed = await deleteApiClient(id);
  if (!removed) {
    return NextResponse.json(
      { success: false, error: "Client not found." },
      { status: 404 }
    );
  }
  const clients = await listApiClients();
  return NextResponse.json({ success: true, clients, ...status() });
}
