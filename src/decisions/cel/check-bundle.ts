import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";
import { compileBundle } from "./compile-bundle.ts";
import { runBundleTests, type BundleTestReport } from "./run-bundle-tests.ts";

/** What compiling a bundle and running its tests found. No failures means it may go live. */
export type BundleChecks = {
  /** Plain-English reasons: compile errors and failed tests. */
  failures: string[];
  tests: BundleTestReport[];
};

/**
 * Compiles every requirement and runs every test. The single source of the "compiles and passes its
 * tests" rule: the converter runs it on a fresh draft and the store runs it again on approve.
 */
export function checkBundle(bundle: RuleBundle): BundleChecks {
  const failures = compileBundle(bundle).map((failure) => failure.error);
  const tests = runBundleTests(bundle);
  for (const report of tests) {
    if (report.passed) continue;
    failures.push(
      "actual" in report
        ? `Test "${report.name}" expected ${report.expected} but got ${report.actual}`
        : `Test "${report.name}" could not run: ${report.error}`,
    );
  }
  return { failures, tests };
}
