import type { BundleRequirement, BundleTest, ClefQuestion, DeclaredType } from "../rule-bundle.ts";

/** One policy parameter from the Gemara assessment plan, e.g. the list of blocked intents. */
export type DraftParameter = { id: string; label: string; description: string; values: unknown[] };

/** Everything the LLM needs to draft one assessment requirement. */
export type DraftRequest = {
  control: { id: string; title: string; objective: string };
  requirement: { id: string; text: string; recommendation?: string };
  parameters: DraftParameter[];
  sensitiveActivities: { id: string; title: string; description: string }[];
  agentAppIds: string[];
  /** Set when the owner rejected the last draft of this control: the reason and what was drafted then. */
  previousAttempt?: {
    version: number;
    reason: string;
    requirement: BundleRequirement;
    tests: BundleTest[];
  };
};

/** What the LLM drafts for one requirement. The converter checks it; the LLM never decides approvability. */
export type RequirementDraft = {
  declarations: Record<string, DeclaredType>;
  policy: Record<string, unknown>;
  requirement: BundleRequirement;
  /** The exact questions for the requirement's Clef question set; empty when it doesn't use Clef. */
  clefQuestions: ClefQuestion[];
  /** Plain-English examples; the converter fills in `req`. */
  tests: Omit<BundleTest, "req">[];
};

/** The LLM's answer when no rule can check a requirement (e.g. it needs a person's judgement), and why. */
export type NotAutomatable = { automatable: false; reason: string };

/** What the LLM answers for one requirement: a draft, or that it can't be automated. */
export type DraftReply = RequirementDraft | NotAutomatable;

/** The one interface to the LLM: draft CEL, declarations, policy, Clef questions and tests for a requirement, or say it can't be automated. */
export type LlmDrafter = (request: DraftRequest) => Promise<DraftReply>;
