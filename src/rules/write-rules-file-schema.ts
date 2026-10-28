import { rulesFileJsonSchema } from "./rules-file.ts";

// Writes schemas/rules-file.schema.json from the zod schema. Run it (`bun run schema`) after changing `rules-file.ts`;
// `rules-file.test.ts` fails until the two match.
const path = `${import.meta.dir}/../../schemas/rules-file.schema.json`;
await Bun.write(path, `${JSON.stringify(rulesFileJsonSchema(), null, 2)}\n`);
console.log(`Wrote ${path}`);
