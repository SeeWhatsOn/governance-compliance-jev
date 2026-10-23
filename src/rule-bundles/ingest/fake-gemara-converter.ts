import { readGemaraControls } from "../converter/read-gemara-controls.ts";
import {
  bundleIdFor,
  shortRequirementId,
  type BundleRequirement,
  type BundleTest,
} from "../rule-bundle.ts";
import type {
  Conversion,
  ConvertedDraft,
  GemaraSubmission,
  RequirementSummary,
} from "./gemara-converter.ts";

// Test-only converter: no LLM. Drafts one bundle per control, with an always-'Failed' expression
// and one test per assessment requirement, so ingest tests can see what was stored.

/** Fake `GemaraConverter`: same bundle ids as the real one, always approvable. */
export async function fakeGemaraConverter(gemara: GemaraSubmission): Promise<Conversion> {
  const { catalogId, controls } = readGemaraControls(gemara);
  const summaries: RequirementSummary[] = [];
  const drafts = controls.map((control): ConvertedDraft => {
    const bundleId = bundleIdFor(control.id);
    const requirements: Record<string, BundleRequirement> = {};
    const tests: BundleTest[] = [];
    for (const { id } of control.requirements) {
      requirements[id] = { uses_clef: false, expression: "'Failed'" };
      tests.push({
        name: `${id} fake test`,
        req: shortRequirementId(id),
        input: {},
        expect: "Failed",
      });
      summaries.push({
        requirementId: id,
        controlId: control.id,
        automated: true,
        bundleId,
        usesClef: false,
        clef: null,
        clefQuestions: [],
      });
    }
    return {
      bundle: {
        id: bundleId,
        control: { "reference-id": catalogId, "entry-id": control.id },
        declarations: {},
        policy: {},
        requirements,
        tests,
      },
      approvable: true,
      checks: { failures: [], tests: [] },
    };
  });
  return { drafts, requirements: summaries };
}
