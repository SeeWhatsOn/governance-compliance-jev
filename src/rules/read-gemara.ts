import { isJsonObject, type JsonObject } from "./json-object.ts";

// Reads fields from schema-checked Gemara. The schema has already been checked, so these only
// narrow types, giving an empty value where a field is missing.

/** A Gemara document's `metadata.type`, e.g. "ControlCatalog" or "Policy". */
export function typeOf(doc: JsonObject): unknown {
  return isJsonObject(doc.metadata) ? doc.metadata.type : undefined;
}

/** The objects in a JSON array, or none when it isn't one. */
export function objects(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

/** The string as it is, or "" when it isn't one. */
export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
