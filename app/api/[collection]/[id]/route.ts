import { NextRequest, NextResponse } from "next/server";
import { getItem, getSchema, isPublicItem } from "@/lib/cms-service";
import { applyCorsHeaders, guardApi } from "@/lib/api-guard";

/**
 * Public read-only API: GET /api/<collection>/<id>
 *
 * GET-only by design — see app/api/[collection]/route.ts for why.
 * Same publish gate as the list route: a draft item's id returns 404 here,
 * not the draft content. Same access control (CORS + optional JWT).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ collection: string; id: string }> }
) {
  const denied = await guardApi(req);
  if (denied) return denied;

  const { collection, id } = await params;
  try {
    const schema = getSchema(collection);
    const item = await getItem(collection, id);
    if (!item || !isPublicItem(schema, item)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const response = NextResponse.json({ data: item });
    return applyCorsHeaders(req, response);
  } catch (e: any) {
    console.error(`GET /api/${collection}/${id} failed:`, e);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}

// CORS preflight — not behind the JWT check (browsers don't send credentials on it).
export async function OPTIONS(req: NextRequest) {
  return applyCorsHeaders(req, new NextResponse(null, { status: 204 }));
}
