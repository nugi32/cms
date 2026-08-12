import { Client as MinioClient } from "minio";

/**
 * MinIO replacement for the old @vercel/blob integration.
 *
 * Objects are stored in a single bucket (MINIO_BUCKET) and served back
 * out through our own Next.js route at /api/media/[pathname], which
 * streams the object from MinIO. This mirrors the previous @vercel/blob
 * shape ({ url, pathname, size, uploadedAt }) so the rest of the app
 * (DynamicForm, media manager page, DeleteBlobButton) didn't need to
 * change how it consumes the result.
 */

const BUCKET = process.env.MINIO_BUCKET || "cms-media";

const useSSL = process.env.MINIO_USE_SSL === "true";

export const minioClient = new MinioClient({
  endPoint: process.env.MINIO_ENDPOINT || "localhost",
  port: parseInt(process.env.MINIO_PORT || "9000", 10),
  useSSL,
  accessKey: process.env.MINIO_ACCESS_KEY || "minioadmin",
  secretKey: process.env.MINIO_SECRET_KEY || "minioadmin123",
});

let bucketEnsured: Promise<void> | null = null;

async function ensureBucket() {
  if (!bucketEnsured) {
    bucketEnsured = (async () => {
      const exists = await minioClient.bucketExists(BUCKET).catch(() => false);
      if (!exists) {
        await minioClient.makeBucket(BUCKET);
      }
    })();
  }
  return bucketEnsured;
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}

function publicUrlFor(pathname: string) {
  // Proxied through our own app instead of exposing MinIO directly,
  // so access control / CORS / caching stay under our control.
  return `${siteUrl()}/api/media/${encodeURIComponent(pathname)}`;
}

export type MediaObject = {
  url: string;
  pathname: string;
  size: number;
  uploadedAt: Date;
  contentType?: string;
};

// --- Upload validation -------------------------------------------------
//
// SECURITY: we never trust the client-supplied `file.type`. It's used only
// as a hint; the actual bytes are sniffed below and only a small, fixed
// set of raster image formats is allowed. In particular SVG is rejected
// (it can carry <script>) and arbitrary Content-Types (e.g. text/html)
// can never make it into MinIO's object metadata, which is what
// app/api/media/[pathname]/route.ts later serves back verbatim. Without
// this, an uploader could plant a same-origin stored-XSS payload that
// executes with any other admin's session when they open the file.

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8MB

const ALLOWED_IMAGE_TYPES = {
  "image/png": (b: Buffer) =>
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  "image/jpeg": (b: Buffer) =>
    b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/gif": (b: Buffer) => {
    if (b.length < 6) return false;
    const header = b.subarray(0, 6).toString("ascii");
    return header === "GIF87a" || header === "GIF89a";
  },
  "image/webp": (b: Buffer) =>
    b.length >= 12 &&
    b.subarray(0, 4).toString("ascii") === "RIFF" &&
    b.subarray(8, 12).toString("ascii") === "WEBP",
} as const;

/** Sniffs the real file type from magic bytes. Returns null if it isn't a
 * recognized, allowed raster image format — regardless of what the
 * uploader claimed the Content-Type / extension was. */
function detectAllowedImageType(buffer: Buffer): string | null {
  for (const [mime, check] of Object.entries(ALLOWED_IMAGE_TYPES)) {
    if (check(buffer)) return mime;
  }
  return null;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** Object keys we generate always look like `<ts>-<rand6>-<slug>.<ext>`. */
const PATHNAME_PATTERN = /^[0-9]+-[a-z0-9]{6}-[a-zA-Z0-9._-]+$/;

export function isValidMediaPathname(pathname: string): boolean {
  return (
    typeof pathname === "string" &&
    pathname.length > 0 &&
    pathname.length <= 300 &&
    !pathname.includes("/") &&
    !pathname.includes("..") &&
    PATHNAME_PATTERN.test(pathname)
  );
}

export async function uploadMedia(file: File): Promise<MediaObject> {
  await ensureBucket();

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File is too large (max ${(MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0)}MB).`
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const detectedType = detectAllowedImageType(buffer);
  if (!detectedType) {
    throw new Error(
      "Unsupported or unrecognized file type. Only PNG, JPEG, GIF, and WebP images are allowed."
    );
  }

  // Base the stored extension on the sniffed type, not the filename the
  // client sent, so a file named "payload.svg" or "x.html" can't smuggle
  // its way into a misleading/executable extension.
  const baseName = file.name.replace(/\.[^./\\]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_") || "image";
  const ext = EXT_BY_MIME[detectedType];
  const pathname = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${baseName}.${ext}`;

  await minioClient.putObject(BUCKET, pathname, buffer, buffer.length, {
    // Always the sniffed, allow-listed type - never the client-supplied one.
    "Content-Type": detectedType,
  });

  return {
    url: publicUrlFor(pathname),
    pathname,
    size: buffer.length,
    uploadedAt: new Date(),
    contentType: detectedType,
  };
}

export async function listMedia(): Promise<MediaObject[]> {
  await ensureBucket();

  return new Promise((resolve, reject) => {
    const objects: MediaObject[] = [];
    const stream = minioClient.listObjectsV2(BUCKET, "", true);
    stream.on("data", (obj) => {
      if (!obj.name) return;
      objects.push({
        url: publicUrlFor(obj.name),
        pathname: obj.name,
        size: obj.size ?? 0,
        uploadedAt: obj.lastModified ?? new Date(),
      });
    });
    stream.on("end", () => {
      // Newest first, similar to how the media page expects it.
      objects.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
      resolve(objects);
    });
    stream.on("error", (err) => reject(err));
  });
}

/** Accepts either a bare pathname/object key or a full /api/media/<pathname> URL. */
export function pathnameFromUrlOrKey(urlOrKey: string): string {
  try {
    const url = new URL(urlOrKey, siteUrl());
    const match = url.pathname.match(/\/api\/media\/(.+)$/);
    if (match) return decodeURIComponent(match[1]);
  } catch {
    // Not a URL, fall through and treat as a plain object key.
  }
  return urlOrKey;
}

export async function deleteMedia(urlOrKey: string): Promise<void> {
  await ensureBucket();
  const pathname = pathnameFromUrlOrKey(urlOrKey);
  if (!isValidMediaPathname(pathname)) {
    throw new Error("Invalid media reference.");
  }
  await minioClient.removeObject(BUCKET, pathname);
}

export async function getMediaStream(pathname: string) {
  await ensureBucket();
  return minioClient.getObject(BUCKET, pathname);
}

export async function statMedia(pathname: string) {
  await ensureBucket();
  return minioClient.statObject(BUCKET, pathname);
}

export { BUCKET as MINIO_BUCKET };

