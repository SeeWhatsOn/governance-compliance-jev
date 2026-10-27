import { expect, test } from "bun:test";
import { rulesFileJsonSchema } from "./rules-file.ts";

// The Sail settings screen reads the JSON file, the skill uses the zod schema; this keeps them in step.
// After changing the zod schema, regenerate with: bun src/rule-sets/write-rules-file-schema.ts

test("schemas/rules-file.schema.json is the rules-file schema the skill uses", async () => {
  const committed: unknown = await Bun.file(
    `${import.meta.dir}/../../schemas/rules-file.schema.json`,
  ).json();

  expect(committed).toEqual(rulesFileJsonSchema());
});
