import { NextRequest, NextResponse } from "next/server";
import { listItems } from "@/lib/cms-service";
import { applyCorsHeaders, guardApi } from "@/lib/api-guard";

/**
 * A hand-written route (as opposed to the generic /api/[collection] one).
 * This is the pattern to copy whenever you need something the generic
 * routes don't cover: create a folder/route.ts under app/api/ and query
 * lib/cms-service.ts however you need. Every PUBLIC route should call
 * guardApi() first (JWT) and wrap its response in applyCorsHeaders() (CORS).
 *
 * Forces status: "published" alongside featured: true so a draft post
 * can never show up here even if someone flips "featured" on by mistake.
 */
export async function GET(request: NextRequest) {
  const denied = await guardApi(request);
  if (denied) return denied;

  const items = await listItems("posts", { featured: "true", status: "published" });
  const response = NextResponse.json({ data: items });
  return applyCorsHeaders(request, response);
}

export async function OPTIONS(request: NextRequest) {
  return applyCorsHeaders(request, new NextResponse(null, { status: 204 }));
}
