import type { ClefQuestion } from "../rule-bundle.ts";
import type { BundleChecks } from "../../decisions/cel/check-bundle.ts";
import type { DraftBundle } from "../store/rule-store.ts";

/** The Gemara documents ingest accepts, one JSON object each. Same keys the scaffold tool returns. */
export type GemaraSubmission = {
  controlCatalog: Record<string, unknown>;
  policy: Record<string, unknown>;
  sensitiveActivities: Record<string, unknown>;
};

/** What the converter found: its own draft rules, plus the CEL compile and test run. No failures means approvable. */
export type DraftChecks = BundleChecks;

/** One bundle the converter drafted. `approvable` is false when it failed to compile or its tests failed. */
export type ConvertedDraft = {
  bundle: DraftBundle;
  approvable: boolean;
  checks: DraftChecks;
};

/** How one assessment requirement was handled: drafted into a bundle (with or without Clef) or flagged. */
export type RequirementSummary =
  | {
      requirementId: string;
      controlId: string;
      automated: true;
      bundleId: string;
      usesClef: boolean;
      /** Clef question set name, or null when the requirement is plain CEL. */
      clef: string | null;
      /** The exact questions Clef will be asked for this requirement. */
      clefQuestions: ClefQuestion[];
    }
  | { requirementId: string; controlId: string; automated: false; reason: string };

/** Converter output: the drafts to store and what happened to every requirement. */
export type Conversion = {
  drafts: ConvertedDraft[];
  requirements: RequirementSummary[];
};

/**
 * Port to the converter (#7): turns schema-valid Gemara into draft bundles with their CEL and tests.
 * Ingest calls it only after validation passes. `createGemaraConverter` is the LLM one; tests may use a fake.
 */
export type GemaraConverter = (gemara: GemaraSubmission) => Promise<Conversion>;

/** Used when no LLM is configured (`ANTHROPIC_API_KEY` unset): refuses, so ingest answers 503. */
export async function converterNeedsApiKey(_gemara: GemaraSubmission): Promise<Conversion> {
  throw new Error("No Gemara converter is configured: set ANTHROPIC_API_KEY");
}
