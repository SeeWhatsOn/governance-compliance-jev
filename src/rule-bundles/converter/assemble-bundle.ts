import type { BundleRequirement, BundleTest, ClefQuestion, DeclaredType } from "../rule-bundle.ts";
import type { DraftBundle } from "../store/rule-store.ts";
import type { RequirementDraft } from "./llm-drafter.ts";

/** A bundle built from per-requirement drafts, plus anything that already rules it out. */
export type AssembledBundle = { bundle: DraftBundle; failures: string[] };

/** Identity of the bundle being built: its id and the Gemara control it enforces. */
export type BundleIdentity = { id: string; control: DraftBundle["control"] };

/**
 * Merges each requirement's draft into one bundle. Declarations and policy values are shared across
 * requirements, so two drafts that disagree on one name are a failure rather than a silent overwrite.
 */
export function assembleBundle(
  identity: BundleIdentity,
  drafts: [string, RequirementDraft][],
): AssembledBundle {
  const failures: string[] = [];
  const declarations: Record<string, DeclaredType> = {};
  const policy: Record<string, unknown> = {};
  const requirements: Record<string, BundleRequirement> = {};
  const clefQuestions: Record<string, ClefQuestion[]> = {};
  const tests: BundleTest[] = [];

  for (const [requirementId, draft] of drafts) {
    for (const [name, type] of Object.entries(draft.declarations)) {
      const existing = declarations[name];
      if (existing !== undefined && existing !== type) {
        failures.push(
          `${requirementId}: declares ${name} as ${type}, another requirement declares it as ${existing}`,
        );
      }
      declarations[name] = existing ?? type;
    }
    for (const [key, value] of Object.entries(draft.policy)) {
      if (key in policy && !Bun.deepEquals(policy[key], value)) {
        failures.push(
          `${requirementId}: policy.${key} differs from the value another requirement set`,
        );
        continue;
      }
      policy[key] = value;
    }

    const { uses_clef, clef, expression } = draft.requirement;
    requirements[requirementId] =
      uses_clef && clef ? { uses_clef, clef, expression } : { uses_clef, expression };
    if (uses_clef) failures.push(...clefFailures(requirementId, draft));
    if (uses_clef && clef)
      clefQuestions[clef] = [...(clefQuestions[clef] ?? []), ...draft.clefQuestions];

    if (draft.tests.length === 0) failures.push(`${requirementId}: has no tests`);
    // The converter, not the LLM, ties each test to its requirement.
    tests.push(...draft.tests.map((t) => ({ ...t, req: requirementId })));
  }

  const bundle: DraftBundle = {
    ...identity,
    declarations,
    policy,
    requirements,
    ...(Object.keys(clefQuestions).length > 0 ? { clef_questions: clefQuestions } : {}),
    tests,
  };
  return { bundle, failures };
}

// A Clef-backed requirement needs a question set, at least one question, and a declared fact per question.
function clefFailures(requirementId: string, draft: RequirementDraft): string[] {
  const failures: string[] = [];
  if (!draft.requirement.clef)
    failures.push(`${requirementId}: uses Clef but names no Clef question set`);
  if (draft.clefQuestions.length === 0)
    failures.push(`${requirementId}: uses Clef but has no Clef questions`);
  for (const question of draft.clefQuestions) {
    if (!(`facts.${question.id}` in draft.declarations)) {
      failures.push(
        `${requirementId}: Clef question "${question.id}" has no declared input facts.${question.id}`,
      );
    }
  }
  return failures;
}
