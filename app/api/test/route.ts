import { NextRequest, NextResponse } from "next/server";
import { listItems } from "@/lib/cms-service";
import { applyCorsHeaders, guardApi } from "@/lib/api-guard";

export async function GET(request: NextRequest) {
  const denied = await guardApi(request);
  if (denied) return denied;

  // Consistent with the other public routes: only published items.
  const items = await listItems("test", { featured: "true", status: "published" });
  return applyCorsHeaders(request, NextResponse.json({ data: items }));
}

export async function OPTIONS(request: NextRequest) {
  return applyCorsHeaders(request, new NextResponse(null, { status: 204 }));
}
