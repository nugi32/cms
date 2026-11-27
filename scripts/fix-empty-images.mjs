// One-off cleanup for audit finding #12.
//
// Before the fix, an untouched file input put a 0-byte File into FormData,
// which validateAndCoerce treated as a value and the BSON driver silently
// stored as an empty object. Result: image fields saved as {} (and possibly
// the literal string "[object Object]" after an edit form round-trip).
//
// This script scans every CMS collection (everything except the internal
// admin/settings ones) and nulls out any field whose value is {} or
// "[object Object]". Safe to run multiple times.
//
// Usage: node scripts/fix-empty-images.mjs
import { MongoClient } from "mongodb";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "headless_cms";

if (!uri) {
  console.error("Missing MONGODB_URI - check your .env.local");
  process.exit(1);
}

// Internal collections that never contain CMS image fields.
const SKIP = new Set(["admins", "admin_setup", "settings", "api_clients"]);

const client = new MongoClient(uri);

async function main() {
  await client.connect();
  const db = client.db(dbName);

  const collections = await db.listCollections().toArray();
  let totalFixed = 0;

  for (const { name } of collections) {
    if (SKIP.has(name)) continue;

    const coll = db.collection(name);
    const cursor = coll.find({});

    for await (const doc of cursor) {
      const clears = {};
      for (const [key, value] of Object.entries(doc)) {
        if (key === "_id") continue;
        const isBogusObject =
          value !== null &&
          typeof value === "object" &&
          !(value instanceof Date) &&
          !Array.isArray(value) &&
          Object.keys(value).length === 0;
        const isBogusString = value === "[object Object]";
        if (isBogusObject || isBogusString) {
          clears[key] = null;
        }
      }

      if (Object.keys(clears).length > 0) {
        await coll.updateOne({ _id: doc._id }, { $set: clears });
        totalFixed += 1;
        console.log(`  ${name}/${doc._id}: cleared ${Object.keys(clears).join(", ")}`);
      }
    }
  }

  console.log(`Done. ${totalFixed} document(s) cleaned.`);
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
