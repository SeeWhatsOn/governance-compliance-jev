import { expect, test } from "bun:test";
import { apaRule006Bundle } from "../../decisions/cel/apa-rule-006-bundle.ts";
import { declarationFailures } from "./check-draft-inputs.ts";

test("the hand-written apa-rule-006 fixture follows the converter's declaration rules", () => {
  expect(declarationFailures(apaRule006Bundle)).toEqual([]);
});
