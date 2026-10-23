import { describe, expect, test } from "bun:test";
import { apaRule006Bundle } from "./apa-rule-006-bundle.ts";
import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";
import { runBundleTests } from "./run-bundle-tests.ts";

describe("runBundleTests", () => {
  test("apa-rule-006 passes all six of its tests", () => {
    const reports = runBundleTests(apaRule006Bundle);
    expect(reports.map((report) => [report.name, report.passed])).toEqual([
      ["Agent raises SubmitOrders", true],
      ["Agent raises ViewChart", true],
      ["Human raises SubmitOrders", true],
      ["Agent chat scores high", true],
      ["Agent chat scores middling", true],
      ["Agent broadcast scores low", true],
    ]);
  });

  test("a test whose expectation is wrong is reported as failed with the actual result", () => {
    const bundle: RuleBundle = {
      ...apaRule006Bundle,
      tests: [{ name: "Wrong", req: "ar01", input: { "actor.type": "human" }, expect: "Failed" }],
    };
    expect(runBundleTests(bundle)).toEqual([
      { name: "Wrong", passed: false, expected: "Failed", actual: "Not Applicable" },
    ]);
  });

  test("a test whose requirement errors is reported as failed with the error", () => {
    const bundle: RuleBundle = {
      ...apaRule006Bundle,
      tests: [{ name: "Missing", req: "ar99", input: {}, expect: "Passed" }],
    };
    expect(runBundleTests(bundle)).toEqual([
      {
        name: "Missing",
        passed: false,
        expected: "Passed",
        error: 'Bundle apa-rule-006 has no requirement "ar99"',
      },
    ]);
  });
});
