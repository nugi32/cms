import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "./mongodb";
import { getJwtSecret, signJwt } from "./jwt";
import { normalizeOrigin } from "./cors";

/**
 * API clients = the whitelist of frontends allowed to read the public API
 * when API_JWT_ENABLED=true.
 *
 * Each client gets ONE signed JWT (shown once, at creation). The token only
 * carries the client id + a token id (jti); the client record in MongoDB is
 * the source of truth, so deleting a client revokes its token immediately
 * (after the short lookup cache below expires) without rotating the secret.
 */
const COLLECTION = "api_clients";
// Audit finding #10: cap issued tokens at 1 year and drop the old
// "0 = never expires" option — a leaked never-expiring token is a permanent
// read key. Existing clients that were created without an expiry keep
// working until they are deleted; new tokens must expire.
const MAX_EXPIRY_DAYS = 365;

interface ApiClientDoc {
  _id: ObjectId;
  name: string;
  /** Optional: if set, browser requests carrying this token must come from this origin. */
  origin?: string;
  jti: string;
  createdAt: Date;
  expiresAt?: Date;
}

export interface ApiClientPublic {
  id: string;
  name: string;
  origin: string | null;
  createdAt: string;
  expiresAt: string | null;
}

async function clients() {
  const db = await getDb();
  return db.collection<ApiClientDoc>(COLLECTION);
}

function toPublic(doc: ApiClientDoc): ApiClientPublic {
  return {
    id: doc._id.toString(),
    name: doc.name,
    origin: doc.origin ?? null,
    createdAt: doc.createdAt.toISOString(),
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
  };
}

export async function listApiClients(): Promise<ApiClientPublic[]> {
  const docs = await (await clients()).find({}).sort({ createdAt: -1 }).toArray();
  return docs.map(toPublic);
}

export async function createApiClient(input: {
  name: string;
  origin?: string;
  expiresInDays?: number;
}): Promise<{ client: ApiClientPublic; token: string }> {
  const secret = getJwtSecret();
  if (!secret) {
    throw new Error(
      "API_JWT_SECRET is missing or shorter than 32 characters. Set it in .env and restart."
    );
  }

  const name = input.name?.trim();
  if (!name) throw new Error("Name is required.");
  if (name.length > 80) throw new Error("Name must be 80 characters or fewer.");

  let origin: string | undefined;
  if (input.origin?.trim()) {
    origin = normalizeOrigin(input.origin);
    if (!/^https?:\/\/[^/\s]+$/.test(origin)) {
      throw new Error("Origin must look like https://example.com");
    }
  }

  const days = input.expiresInDays ?? 365;
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRY_DAYS) {
    throw new Error(
      `Expiry must be a whole number of days between 1 and ${MAX_EXPIRY_DAYS}.`
    );
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  const jti = randomBytes(16).toString("hex");

  const doc: ApiClientDoc = {
    _id: new ObjectId(),
    name,
    jti,
    createdAt: now,
    ...(origin ? { origin } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
  await (await clients()).insertOne(doc);
  const id = doc._id.toString();

  const token = signJwt(
    {
      sub: id,
      jti,
      typ: "client",
      iat: Math.floor(now.getTime() / 1000),
      ...(expiresAt ? { exp: Math.floor(expiresAt.getTime() / 1000) } : {}),
    },
    secret
  );

  return { client: toPublic(doc), token };
}

export async function deleteApiClient(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const result = await (await clients()).deleteOne({ _id: new ObjectId(id) });
  lookupCache.delete(id);
  return result.deletedCount === 1;
}

/* ---------- per-request lookup (cached briefly) ---------- */

interface ActiveClient {
  jti: string;
  origin?: string;
}

// A signed token still has to be checked against the client record (so
// revoking works), but hitting MongoDB on every API call is wasteful — and
// slow if the database is cold. Cache the answer (including "not found")
// for a short time. Trade-off: on a multi-instance deploy, revoking a
// client can take up to LOOKUP_TTL_MS to take effect on other instances.
const LOOKUP_TTL_MS = 30_000;
const LOOKUP_MAX_ENTRIES = 500;
const lookupCache = new Map<string, { until: number; client: ActiveClient | null }>();

export async function findActiveClient(id: string): Promise<ActiveClient | null> {
  if (!ObjectId.isValid(id)) return null;

  const hit = lookupCache.get(id);
  if (hit && hit.until > Date.now()) return hit.client;

  const doc = await (await clients()).findOne({ _id: new ObjectId(id) });
  const client: ActiveClient | null = doc
    ? { jti: doc.jti, ...(doc.origin ? { origin: doc.origin } : {}) }
    : null;

  if (lookupCache.size >= LOOKUP_MAX_ENTRIES) lookupCache.clear();
  lookupCache.set(id, { until: Date.now() + LOOKUP_TTL_MS, client });
  return client;
}
