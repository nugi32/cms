import { NextRequest, NextResponse } from "next/server";
import { getMediaStream, statMedia } from "@/lib/minio";

// Public route — anyone with the URL can view the image, same as a
// Vercel Blob public URL. Uploading/deleting still require an admin
// session (enforced in app/admin/actions.ts).
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pathname: string }> }
) {
  const { pathname: rawPathname } = await context.params;
  const pathname = decodeURIComponent(rawPathname);

  try {
    const stat = await statMedia(pathname);
    const stream = await getMediaStream(pathname);

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    const body = Buffer.concat(chunks);

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": stat.metaData?.["content-type"] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
