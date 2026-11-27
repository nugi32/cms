import { ObjectId } from "mongodb";
import { getDb } from "./mongodb";
import { CollectionSchema, schemas } from "./schemas";

export function getAllSchemas(): CollectionSchema[] {
  return schemas;
}

export function getSchema(collection: string): CollectionSchema {
  const schema = schemas.find((s) => s.name === collection);
  if (!schema) {
    throw new Error(`Unknown collection: "${collection}"`);
  }
  return schema;
}

function serialize(doc: any) {
  if (!doc) return doc;
  return { ...doc, _id: doc._id.toString() };
}

// Every list query is bounded: an unbounded find().toArray() on a public
// endpoint is a memory/CPU DoS vector and makes bulk scraping trivial.
// Callers may ask for fewer items via ?limit=, never more than MAX_LIMIT.
export const LIST_DEFAULT_LIMIT = 200;
export const LIST_MAX_LIMIT = 500;

/**
 * Lists items in a collection. `filters` is a flat key/value map (e.g. from
 * URL search params) — only keys that match a real field on the schema are
 * applied, and values are coerced to that field's type. Unknown keys are
 * ignored rather than erroring, so callers can pass query params straight
 * through. Results are always capped (see LIST_MAX_LIMIT); pass
 * { limit, skip } for pagination.
 */
export async function listItems(
  collection: string,
  filters: Record<string, string> = {},
  options: { limit?: number; skip?: number } = {}
) {
  const schema = getSchema(collection);
  const db = await getDb();

  const query: Record<string, any> = {};
  for (const [key, value] of Object.entries(filters)) {
    const field = schema.fields.find((f) => f.name === key);
    if (!field) continue;
    if (field.type === "boolean") query[key] = value === "true";
    else if (field.type === "number") {
      const n = Number(value);
      // A non-numeric filter can never match a number field — skip it
      // rather than querying with NaN.
      if (Number.isFinite(n)) query[key] = n;
    } else query[key] = value;
  }

  const requestedLimit = Number.isFinite(options.limit)
    ? Math.trunc(options.limit as number)
    : LIST_DEFAULT_LIMIT;
  const limit = Math.min(Math.max(requestedLimit, 1), LIST_MAX_LIMIT);
  const requestedSkip = Number.isFinite(options.skip)
    ? Math.trunc(options.skip as number)
    : 0;
  const skip = Math.max(requestedSkip, 0);

  const docs = await db
    .collection(schema.name)
    .find(query)
    .sort({ _id: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
  return docs.map(serialize);
}

export async function getItem(collection: string, id: string) {
  const schema = getSchema(collection);
  if (!ObjectId.isValid(id)) return null;
  const db = await getDb();
  const doc = await db
    .collection(schema.name)
    .findOne({ _id: new ObjectId(id) });
  return serialize(doc);
}

const PUBLISHED_STATUS = "published";

/**
 * True if this schema has a draft/publish concept (a "status" select field
 * whose options include "published"). Collections without one (e.g.
 * "categories") are always public.
 */
export function hasPublishGate(schema: CollectionSchema): boolean {
  return schema.fields.some(
    (f) =>
      f.name === "status" &&
      f.type === "select" &&
      f.options?.includes(PUBLISHED_STATUS)
  );
}

/** Whether a given item should be visible through the public REST API / site. */
export function isPublicItem(schema: CollectionSchema, item: Record<string, any>): boolean {
  if (!hasPublishGate(schema)) return true;
  return item.status === PUBLISHED_STATUS;
}

/**
 * Validates + coerces raw form/JSON input against a collection's schema.
 *
 * `providedKeys` is the set of field names the client actually submitted
 * (for form data: every rendered input, even untouched ones). It lets an
 * update distinguish "field absent from the form" (leave stored value
 * alone) from "field submitted but emptied" (clear it to null). Defaults
 * to the keys of `raw`.
 *
 * Rules enforced here (all were gaps found in the security audit):
 * - A 0-byte File (what browsers put in FormData for an untouched file
 *   input) counts as EMPTY. Previously it was stored as-is and the BSON
 *   driver silently serialized it to `{}`.
 * - text / textarea / richtext / image values must be strings — a File or
 *   any other object never reaches the database.
 * - select values must be one of the schema's options (enum enforcement).
 * - relation values must be valid ObjectIds.
 */
export function validateAndCoerce(
  schema: CollectionSchema,
  raw: Record<string, any>,
  providedKeys?: Set<string>
) {
  const provided = providedKeys ?? new Set(Object.keys(raw));
  const data: Record<string, any> = {};
  const errors: Record<string, string> = {};

  for (const field of schema.fields) {
    const value = raw[field.name];

    const isRawFile = typeof File !== "undefined" && value instanceof File;
    const isEmpty =
      value === undefined ||
      value === null ||
      value === "" ||
      (isRawFile && value.size === 0);

    if (field.required && isEmpty && field.type !== "boolean") {
      errors[field.name] = `${field.label} is required`;
      continue;
    }

    if (isEmpty) {
      if (field.type === "boolean") {
        data[field.name] = value === "on" || value === true;
      } else if (provided.has(field.name)) {
        // Submitted-but-blank optional field → clear it. (An untouched
        // file input also lands here, which is exactly right: nothing
        // was uploaded, so there is nothing to store.)
        data[field.name] = null;
      }
      // field not in the form at all → leave the stored value untouched
      continue;
    }

    switch (field.type) {
      case "number": {
        const n = Number(value);
        if (typeof value !== "number" && typeof value !== "string") {
          errors[field.name] = `${field.label} must be a number`;
        } else if (Number.isNaN(n)) {
          errors[field.name] = `${field.label} must be a number`;
        } else {
          data[field.name] = n;
        }
        break;
      }
      case "boolean":
        data[field.name] = value === "on" || value === true || value === "true";
        break;
      case "date": {
        if (typeof value !== "string" && typeof value !== "number") {
          errors[field.name] = `${field.label} must be a valid date`;
          break;
        }
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) {
          errors[field.name] = `${field.label} must be a valid date`;
        } else {
          data[field.name] = d;
        }
        break;
      }
      case "select": {
        if (typeof value !== "string" || !field.options?.includes(value)) {
          errors[field.name] = `${field.label} must be one of: ${
            field.options?.join(", ") ?? "(no options defined)"
          }`;
        } else {
          data[field.name] = value;
        }
        break;
      }
      case "relation": {
        if (typeof value !== "string" || !ObjectId.isValid(value)) {
          errors[field.name] = `${field.label} must reference a valid item.`;
        } else {
          data[field.name] = value;
        }
        break;
      }
      case "image": {
        if (isRawFile) {
          // DynamicForm uploads the file first and stores the returned
          // URL string; a raw File here means the upload step was skipped.
          errors[field.name] = `${field.label}: upload the image first.`;
        } else if (typeof value !== "string" || !/^https?:\/\//i.test(value)) {
          errors[field.name] = `${field.label} must be an http(s) image URL.`;
        } else {
          data[field.name] = value;
        }
        break;
      }
      case "text":
      case "textarea":
      case "richtext": {
        if (typeof value !== "string") {
          errors[field.name] = `${field.label} must be text.`;
        } else {
          data[field.name] = value;
        }
        break;
      }
      default:
        data[field.name] = value;
    }
  }

  return { data, errors };
}

export async function createItem(collection: string, raw: Record<string, any>) {
  const schema = getSchema(collection);
  const { data, errors } = validateAndCoerce(schema, raw);
  if (Object.keys(errors).length) return { errors };

  const db = await getDb();
  data.createdAt = new Date();
  data.updatedAt = new Date();
  const result = await db.collection(schema.name).insertOne(data);
  return { id: result.insertedId.toString() };
}

export async function updateItem(
  collection: string,
  id: string,
  raw: Record<string, any>
) {
  const schema = getSchema(collection);
  if (!ObjectId.isValid(id)) {
    return { errors: { _id: "Invalid id." } };
  }

  const { data, errors } = validateAndCoerce(schema, raw);
  if (Object.keys(errors).length) return { errors };

  const db = await getDb();
  data.updatedAt = new Date();
  const result = await db
    .collection(schema.name)
    .updateOne({ _id: new ObjectId(id) }, { $set: data });
  // Report honestly: an id that parses but matches nothing is a 404, not a
  // silent success.
  if (result.matchedCount === 0) {
    return { errors: { _id: "Item not found." } };
  }
  return { id };
}

export async function deleteItem(collection: string, id: string) {
  const schema = getSchema(collection);
  if (!ObjectId.isValid(id)) {
    return { success: false as const, error: "Invalid id." };
  }
  const db = await getDb();
  const result = await db
    .collection(schema.name)
    .deleteOne({ _id: new ObjectId(id) });
  if (result.deletedCount === 0) {
    return { success: false as const, error: "Item not found." };
  }
  return { success: true as const };
}

/** Picks the best field to use as an entry's title, for any collection */
export function getPrimaryField(schema: CollectionSchema): string {
  const preferred = ["title", "name", "heading"];
  for (const name of preferred) {
    if (schema.fields.some((f) => f.name === name)) return name;
  }
  const firstText = schema.fields.find((f) => f.type === "text");
  return firstText?.name ?? schema.fields[0]?.name ?? "_id";
}

/** Picks the best field to use as an entry's short summary, if any */
export function getSummaryField(schema: CollectionSchema): string | undefined {
  const preferred = ["excerpt", "description", "summary", "bio"];
  for (const name of preferred) {
    if (schema.fields.some((f) => f.name === name)) return name;
  }
  return schema.fields.find((f) => f.type === "textarea")?.name;
}

/** Picks the first image field, if any */
export function getImageField(schema: CollectionSchema): string | undefined {
  return schema.fields.find((f) => f.type === "image")?.name;
}

/** Builds { fieldName: [{id, label}] } for every "relation" field in a schema */
export async function getRelationOptions(schema: CollectionSchema) {
  const options: Record<string, { id: string; label: string }[]> = {};

  for (const field of schema.fields) {
    if (field.type === "relation" && field.relationTo) {
      const items = await listItems(field.relationTo);
      const titleField = field.titleField || "name";
      options[field.name] = items.map((item) => ({
        id: item._id,
        label: item[titleField] ?? item._id,
      }));
    }
  }

  return options;
}
