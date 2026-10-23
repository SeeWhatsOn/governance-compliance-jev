import { describe, expect, test } from "bun:test";
import { worstOutcome } from "./worst-outcome.ts";

describe("worstOutcome", () => {
  test("Passed and Not Applicable give Approve", () => {
    expect(worstOutcome(["Passed", "Not Applicable"])).toBe("Approve");
  });

  test("any Needs Review without a Failed gives Review", () => {
    expect(worstOutcome(["Passed", "Needs Review", "Not Applicable"])).toBe("Review");
  });

  test("any Failed gives Block, even beside Needs Review", () => {
    expect(worstOutcome(["Needs Review", "Failed", "Passed"])).toBe("Block");
  });

  test("no requirements gives Approve", () => {
    expect(worstOutcome([])).toBe("Approve");
  });
});
