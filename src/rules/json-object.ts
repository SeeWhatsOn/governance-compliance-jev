/** A parsed JSON object: not null, not an array. */
export type JsonObject = Record<string, unknown>;

/** True for a parsed JSON object (not null, not an array). Used wherever request bodies or Gemara are narrowed. */
export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
