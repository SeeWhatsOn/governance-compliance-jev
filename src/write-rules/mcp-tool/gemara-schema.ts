import { SCHEMA_DIR, type GemaraType } from "../check-gemara/check-gemara";

// Every type's definitions build on these, so they go with each type's own file.
const sharedFiles = ["metadata.cue", "entities.cue", "collections.cue", "mapping_inline.cue"];

/** The vendored CUE schema for one Gemara type (`Policy` reads `policy.cue`) plus the shared definitions. */
export async function readGemaraSchema(type: GemaraType): Promise<string> {
  const files = [`${type.toLowerCase()}.cue`, ...sharedFiles];
  const parts = await Promise.all(
    files.map(async (file) => `// ---- ${file}\n${await Bun.file(`${SCHEMA_DIR}/${file}`).text()}`),
  );
  return parts.join("\n");
}
