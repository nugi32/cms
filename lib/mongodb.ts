import { MongoClient, Db } from "mongodb";

const uri = process.env.MONGODB_URI as string;
const dbName = process.env.MONGODB_DB || "headless_cms";

if (!uri) {
  throw new Error("Missing MONGODB_URI in .env.local");
}

declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

/**
 * Opens a connection and, if it FAILS, forgets it.
 *
 * Previously the connection promise was cached on `global` forever. If the
 * very first connect failed (typically: mongod/Atlas was asleep and still
 * waking up), that rejected promise stayed cached and every later request
 * failed with the same error until the whole server was restarted. Clearing
 * the cache on failure means the next request simply tries again, which is
 * what you want while a sleeping database is coming back up.
 */
function connect(): Promise<MongoClient> {
  const client = new MongoClient(uri);
  return client.connect().catch(async (error) => {
    global._mongoClientPromise = undefined;
    await client.close().catch(() => {});
    throw error;
  });
}

// Cache the connection on `global` in every environment, not just dev, so a
// warm serverless instance (Vercel etc.) and dev HMR both reuse one client.
export function getClient(): Promise<MongoClient> {
  if (!global._mongoClientPromise) {
    global._mongoClientPromise = connect();
  }
  return global._mongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const c = await getClient();
  return c.db(dbName);
}

export default getClient;
