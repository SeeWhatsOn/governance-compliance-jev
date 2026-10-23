// Rule bundle shape from docs/spec.md "Rule bundle shape", and how its ids are formed. Shared by the converter (#7), the store (#5) and the evaluator (decisions/cel).

/** Every Gemara result a requirement's CEL expression may return. Shared by the evaluator and the LLM drafter's schema. */
export const requirementResults = ["Passed", "Needs Review", "Failed", "Not Applicable"] as const;

/** Gemara result one requirement's CEL expression returns. */
export type RequirementResult = (typeof requirementResults)[number];

/** The bundle id for a control. Stable, so resubmitting a control makes the next version of the same bundle. */
export function bundleIdFor(controlId: string): string {
  return `${controlId}-rule`;
}

/** The short form a bundle test may use for a requirement key: its last dotted part (`ar01`). */
export function shortRequirementId(requirementKey: string): string {
  return requirementKey.split(".").at(-1) ?? requirementKey;
}

/** True when a bundle test's `req` names this requirement key, in full or by its short form. */
export function namesRequirement(req: string, requirementKey: string): boolean {
  return req === requirementKey || req === shortRequirementId(requirementKey);
}

/** CEL type names a bundle may declare for an input. */
export type DeclaredType = "string" | "double" | "int" | "bool" | "list" | "map";

/** One requirement's CEL rule; `clef` names the Clef question set when `uses_clef` is true. */
export type BundleRequirement = {
  uses_clef: boolean;
  clef?: string;
  expression: string;
};

/** One question Clef scores from free text; the score reaches CEL as `facts.<id>`, a double from 0 to 1. */
export type ClefQuestion = {
  id: string;
  text: string;
};

/** One example the bundle must pass; `req` is the requirement key or its short suffix (`ar01`). */
export type BundleTest = {
  name: string;
  req: string;
  /** Inputs keyed by declared name, e.g. `{ "actor.type": "agent" }`. */
  input: Record<string, unknown>;
  expect: RequirementResult;
};

/** A versioned set of CEL rules for one Gemara control. */
export type RuleBundle = {
  id: string;
  version: number;
  control: { "reference-id": string; "entry-id": string };
  approved_by?: string;
  approved_at?: string;
  /** Input name (dotted, e.g. `actor.type`) to its CEL type. */
  declarations: Record<string, DeclaredType>;
  /** Policy values, read in CEL as `policy.<key>`. */
  policy: Record<string, unknown>;
  requirements: Record<string, BundleRequirement>;
  /** The exact Clef questions, keyed by question set (a requirement's `clef`). Absent when no requirement uses Clef. */
  clef_questions?: Record<string, ClefQuestion[]>;
  tests: BundleTest[];
};
