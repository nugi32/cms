import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";

/**
 * Cloudinary replacement for the previous MinIO / @vercel/blob integration.
 *
 * Media is uploaded straight to Cloudinary and served back from Cloudinary's
 * own CDN (the `secure_url` Cloudinary returns) instead of being proxied
 * through our own /api/media route. This mirrors the previous MediaObject
 * shape ({ url, pathname, size, uploadedAt, contentType }) so the rest of
 * the app (DynamicForm, media manager page, DeleteBlobButton) didn't need
 * to change how it consumes the result.
 */

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

// All uploads live under this folder in the Cloudinary account, similar to
// how MINIO_BUCKET scoped objects to a single bucket.
const FOLDER = process.env.CLOUDINARY_FOLDER || "cms-media";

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
// can never make it into what we hand Cloudinary. We additionally upload
// with resource_type: "image" so Cloudinary itself refuses non-image
// payloads, and we serve back Cloudinary's own CDN URL rather than
// streaming bytes through our own route, so there's no server-side code
// on our side that echoes stored content back with an attacker-chosen
// Content-Type.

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

/** Public IDs we generate always look like `<folder>/<ts>-<rand6>-<slug>`. */
const KEY_PATTERN = /^[0-9]+-[a-z0-9]{6}-[a-zA-Z0-9._-]+$/;

export function isValidMediaPathname(pathname: string): boolean {
  if (typeof pathname !== "string" || pathname.length === 0 || pathname.length > 300) {
    return false;
  }
  if (pathname.includes("..")) return false;

  const parts = pathname.split("/");
  if (parts.length === 1) {
    return KEY_PATTERN.test(parts[0]);
  }
  if (parts.length === 2) {
    return parts[0] === FOLDER && KEY_PATTERN.test(parts[1]);
  }
  return false;
}

function uploadBuffer(buffer: Buffer, publicId: string): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        resource_type: "image",
        overwrite: false,
        // Cloudinary re-derives the format from the actual bytes it
        // receives, not from any filename/extension we pass it.
      },
      (error, result) => {
        if (error || !result) {
          // The Cloudinary SDK's error callback often hands back a plain
          // object (e.g. { message, http_code, name }) rather than a real
          // Error instance, so callers doing `error instanceof Error` would
          // silently lose the real reason and fall back to a generic
          // message. Normalize it into a proper Error with the underlying
          // message preserved so it's visible in logs and to the caller.
          const message =
            (error && typeof error === "object" && "message" in error
              ? String((error as { message?: unknown }).message)
              : undefined) || "Cloudinary upload failed";
          console.error("Cloudinary upload_stream error:", error);
          reject(new Error(message));
          return;
        }
        resolve(result);
      }
    );
    stream.end(buffer);
  });
}

export async function uploadMedia(file: File): Promise<MediaObject> {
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

  // Base the generated key on the sniffed type's presence, not the filename
  // the client sent, so a file named "payload.svg" or "x.html" can't smuggle
  // its way into a misleading id. The extension itself is irrelevant to
  // Cloudinary (it derives the real format from the bytes) but keeping a
  // slug here keeps ids human-readable in the Cloudinary dashboard.
  const baseName = file.name.replace(/\.[^./\\]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_") || "image";
  const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${baseName}`;
  const publicId = `${FOLDER}/${key}`;

  const result = await uploadBuffer(buffer, publicId);

  return {
    url: result.secure_url,
    pathname: publicId,
    size: result.bytes ?? buffer.length,
    uploadedAt: result.created_at ? new Date(result.created_at) : new Date(),
    contentType: result.format ? `image/${result.format}` : detectedType,
  };
}

export async function listMedia(): Promise<MediaObject[]> {
  const result = await cloudinary.api.resources({
    type: "upload",
    resource_type: "image",
    prefix: `${FOLDER}/`,
    max_results: 500,
  });

  const objects: MediaObject[] = (result.resources ?? []).map(
    (r: {
      public_id: string;
      secure_url: string;
      bytes?: number;
      created_at: string;
      format?: string;
    }) => ({
      url: r.secure_url,
      pathname: r.public_id,
      size: r.bytes ?? 0,
      uploadedAt: new Date(r.created_at),
      contentType: r.format ? `image/${r.format}` : undefined,
    })
  );

  // Newest first, similar to how the media page expects it.
  objects.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
  return objects;
}

/** Accepts either a bare Cloudinary public_id or a full Cloudinary delivery
 * URL (e.g. https://res.cloudinary.com/<cloud>/image/upload/v123/<id>.png). */
export function pathnameFromUrlOrKey(urlOrKey: string): string {
  try {
    const url = new URL(urlOrKey);
    const match = url.pathname.match(/\/upload\/(?:v\d+\/)?(.+)$/);
    if (match) {
      const withExt = decodeURIComponent(match[1]);
      // Cloudinary always appends exactly one `.<format>` after the public
      // id, regardless of any dots already inside the id itself.
      return withExt.replace(/\.[a-zA-Z0-9]+$/, "");
    }
  } catch {
    // Not a URL, fall through and treat as a plain public id.
  }
  return urlOrKey;
}

export async function deleteMedia(urlOrKey: string): Promise<void> {
  const pathname = pathnameFromUrlOrKey(urlOrKey);
  if (!isValidMediaPathname(pathname)) {
    throw new Error("Invalid media reference.");
  }
  const result = await cloudinary.uploader.destroy(pathname, { resource_type: "image" });
  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error(`Unable to delete media (${result.result}).`);
  }
}

export { FOLDER as CLOUDINARY_FOLDER };
