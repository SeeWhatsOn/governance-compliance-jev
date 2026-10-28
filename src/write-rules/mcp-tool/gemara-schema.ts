// node:fs, not Bun.file: this ships in the plugin's MCP server, which runs on Node.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_DIR, type GemaraType } from "../check-gemara/check-gemara";

// Every type's definitions build on these, so they go with each type's own file.
const sharedFiles = ["metadata.cue", "entities.cue", "collections.cue", "mapping_inline.cue"];

/** The vendored CUE schema for one Gemara type (`Policy` reads `policy.cue`) plus the shared definitions. */
export async function readGemaraSchema(type: GemaraType): Promise<string> {
  const files = [`${type.toLowerCase()}.cue`, ...sharedFiles];
  const parts = await Promise.all(
    files.map(async (file) => `// ---- ${file}\n${await readFile(join(SCHEMA_DIR, file), "utf8")}`),
  );
  return parts.join("\n");
}
