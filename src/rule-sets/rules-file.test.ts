import { expect, test } from "bun:test";
import { rulesFileJsonSchema, rulesFileSchema } from "./rules-file.ts";

// The Sail settings screen reads the JSON file, the skill uses the zod schema; this keeps them in step.
// After changing the zod schema, regenerate with: bun src/rule-sets/write-rules-file-schema.ts

test("schemas/rules-file.schema.json is the rules-file schema the skill uses", async () => {
  const committed: unknown = await Bun.file(
    `${import.meta.dir}/../../schemas/rules-file.schema.json`,
  ).json();

  expect(committed).toEqual(rulesFileJsonSchema());
});

function fileWith(rules: { id: string; block: number; review: number }[]) {
  return {
    name: "Orders",
    rulesHash: `sha256:${"a".repeat(64)}`,
    watch: { sourceAppIds: [], intents: [], contextTypes: [] },
    rules: rules.map(({ id, block, review }) => ({
      id,
      controlId: "c01",
      question: "Does it break the rule?",
      thresholds: { block, review },
    })),
  };
}

test("a rule whose review threshold is above its block threshold is refused, as the engine does", () => {
  const result = rulesFileSchema.safeParse(fileWith([{ id: "ar01", block: 0.5, review: 0.8 }]));

  expect(result.error?.issues.map((i) => i.message)).toEqual(["review must not be above block"]);
});

test("two rules with the same id in one file are refused, as the engine does", () => {
  const result = rulesFileSchema.safeParse(
    fileWith([
      { id: "ar01", block: 0.8, review: 0.5 },
      { id: "ar01", block: 0.8, review: 0.5 },
    ]),
  );

  expect(result.error?.issues.map((i) => ({ path: i.path, message: i.message }))).toEqual([
    { path: ["rules", 1, "id"], message: "duplicate rule id ar01" },
  ]);
});
