import { NextResponse } from "next/server";
import { listItems } from "@/lib/cms-service";

export async function GET() {
  // Consistent with the other public routes: only published items.
  const items = await listItems("test", { featured: "true", status: "published" });
  return NextResponse.json({ data: items });
}