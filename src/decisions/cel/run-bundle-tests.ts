import { evaluateRequirement } from "./evaluate-requirement.ts";
import {
  namesRequirement,
  type RequirementResult,
  type RuleBundle,
} from "../../rule-bundles/rule-bundle.ts";

/** Outcome of one bundle test: the actual result, or the error that stopped evaluation. */
export type BundleTestReport = {
  name: string;
  passed: boolean;
  expected: RequirementResult;
} & ({ actual: RequirementResult } | { error: string });

/** Runs every test in the bundle and reports pass or fail for each, in order. */
export function runBundleTests(bundle: RuleBundle): BundleTestReport[] {
  return bundle.tests.map((bundleTest) => {
    const evaluation = evaluateRequirement(
      bundle,
      resolveRequirementId(bundle, bundleTest.req),
      bundleTest.input,
    );
    if (!evaluation.ok) {
      return {
        name: bundleTest.name,
        passed: false,
        expected: bundleTest.expect,
        error: evaluation.error,
      };
    }
    return {
      name: bundleTest.name,
      passed: evaluation.result === bundleTest.expect,
      expected: bundleTest.expect,
      actual: evaluation.result,
    };
  });
}

// Tests may name a requirement by its short suffix ("ar01") as in the spec, or by its full key.
function resolveRequirementId(bundle: RuleBundle, req: string): string {
  if (req in bundle.requirements) return req;
  return Object.keys(bundle.requirements).find((key) => namesRequirement(req, key)) ?? req;
}
