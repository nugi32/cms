import { NextRequest, NextResponse } from "next/server";
import { listItems, getSchema, hasPublishGate } from "@/lib/cms-service";
import { applyCorsHeaders, guardApi } from "@/lib/api-guard";

/**
 * Public read-only API: GET /api/<collection>
 * Supports simple equality filters via query params, e.g.
 *   /api/posts?status=published
 *   /api/posts?slug=my-first-post
 *
 * Pagination: ?limit= (1–500, default 200) and ?skip= (default 0). Results
 * are always capped so one request can't force the server to load an
 * entire collection into memory.
 *
 * Access control (see lib/api-guard.ts): CORS for browsers, plus an
 * optional JWT bearer token when API_JWT_ENABLED=true in .env.
 *
 * This route only exports GET — there is no POST here on purpose.
 * All writes go through the admin's server actions (app/admin/actions.ts),
 * which call lib/cms-service.ts directly. If you need write access from
 * an external client, add an authenticated route/action deliberately
 * rather than opening this one up.
 *
 * For collections with a draft/publish workflow (a "status" field), this
 * route (and therefore the public site, which reads through it) only ever
 * returns published items — any client-supplied ?status= is overridden so
 * drafts can't be fetched by guessing the query param.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ collection: string }> }
) {
  const denied = await guardApi(req);
  if (denied) return denied;

  const { collection } = await params;
  try {
    const schema = getSchema(collection); // throws if unknown collection

    const filters: Record<string, string> = {};
    req.nextUrl.searchParams.forEach((value, key) => {
      filters[key] = value;
    });

    if (hasPublishGate(schema)) {
      filters.status = "published";
    }

    // listItems clamps both values (max LIST_MAX_LIMIT) — invalid input
    // simply falls back to the defaults.
    const items = await listItems(collection, filters, {
      limit: Number(req.nextUrl.searchParams.get("limit")) || undefined,
      skip: Number(req.nextUrl.searchParams.get("skip")) || undefined,
    });
    const response = NextResponse.json({ data: items });
    return applyCorsHeaders(req, response);
  } catch (e: any) {
    console.error(`GET /api/${collection} failed:`, e);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}

// CORS preflight. Browsers never send the Authorization header on a
// preflight, so this is intentionally NOT behind the JWT check.
export async function OPTIONS(req: NextRequest) {
  return applyCorsHeaders(req, new NextResponse(null, { status: 204 }));
}
