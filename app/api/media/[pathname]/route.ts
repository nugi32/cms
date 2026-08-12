import { NextRequest, NextResponse } from "next/server";
import { getMediaStream, statMedia, isValidMediaPathname } from "@/lib/minio";

// Public route — anyone with the URL can view the image, same as a
// Vercel Blob public URL. Uploading/deleting still require an admin
// session (enforced in app/admin/actions.ts).
//
// SECURITY: the Content-Type set here comes from object metadata that
// lib/minio.ts's uploadMedia() writes — and that function only ever
// stores a sniffed, allow-listed image type (never whatever the
// uploader claimed). We still add `nosniff` and force `inline` display
// as defense in depth, so this route can never be used to serve
// something a browser would execute as HTML/script even if that
// invariant were ever broken upstream.
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pathname: string }> }
) {
  const { pathname: rawPathname } = await context.params;
  const pathname = decodeURIComponent(rawPathname);

  if (!isValidMediaPathname(pathname)) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const stat = await statMedia(pathname);
    const stream = await getMediaStream(pathname);

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    const body = Buffer.concat(chunks);

    const contentType = stat.metaData?.["content-type"] || "application/octet-stream";

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename="${encodeURIComponent(pathname)}"`,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}

