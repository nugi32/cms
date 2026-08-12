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

export async function uploadMedia(file: File): Promise<MediaObject> {
  await ensureBucket();

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const pathname = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

  await minioClient.putObject(BUCKET, pathname, buffer, buffer.length, {
    "Content-Type": file.type || "application/octet-stream",
  });

  return {
    url: publicUrlFor(pathname),
    pathname,
    size: buffer.length,
    uploadedAt: new Date(),
    contentType: file.type || "application/octet-stream",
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
