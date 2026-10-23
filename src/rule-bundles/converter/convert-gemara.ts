import { checkBundle } from "../../decisions/cel/check-bundle.ts";
import type {
  Conversion,
  ConvertedDraft,
  DraftChecks,
  GemaraConverter,
  GemaraSubmission,
  RequirementSummary,
} from "../ingest/gemara-converter.ts";
import type { BundleVersion, RuleStore } from "../store/rule-store.ts";
import { bundleIdFor, namesRequirement } from "../rule-bundle.ts";
import { assembleBundle } from "./assemble-bundle.ts";
import { declarationFailures, policyFailures } from "./check-draft-inputs.ts";
import type { DraftReply, DraftRequest, LlmDrafter, RequirementDraft } from "./llm-drafter.ts";
import {
  readGemaraControls,
  type GemaraControl,
  type GemaraReading,
  type GemaraRequirement,
} from "./read-gemara-controls.ts";

/** What the converter needs: the LLM, and the store to find why an earlier draft was rejected. */
export type GemaraConverterDeps = {
  drafter: LlmDrafter;
  ruleStore: Pick<RuleStore, "lastRejection">;
};

const manualReason =
  "Marked Manual in the policy's assessment plan: a person checks it, so it is not converted";

/**
 * The real converter: per automatable assessment requirement, the LLM drafts CEL, declarations,
 * policy values, Clef questions and tests; then the converter (never the LLM) checks the declarations,
 * compiles the CEL and runs the tests, and only a draft with no failures is approvable. One bundle per control.
 */
export function createGemaraConverter(deps: GemaraConverterDeps): GemaraConverter {
  async function convertGemara(gemara: GemaraSubmission): Promise<Conversion> {
    const reading = readGemaraControls(gemara);
    const drafts: ConvertedDraft[] = [];
    const requirements: RequirementSummary[] = [];
    for (const control of reading.controls) {
      const result = await convertControl(deps, reading, control);
      if (result.draft) drafts.push(result.draft);
      requirements.push(...result.requirements);
    }
    return { drafts, requirements };
  }
  return convertGemara;
}

async function convertControl(
  deps: GemaraConverterDeps,
  reading: GemaraReading,
  control: GemaraControl,
): Promise<{ draft: ConvertedDraft | null; requirements: RequirementSummary[] }> {
  const bundleId = bundleIdFor(control.id);
  const rejected = deps.ruleStore.lastRejection(bundleId);
  const automated = control.requirements.filter((req) => !req.manual);

  async function draftRequirement(req: GemaraRequirement): Promise<[string, DraftReply]> {
    const request: DraftRequest = {
      control: { id: control.id, title: control.title, objective: control.objective },
      requirement: {
        id: req.id,
        text: req.text,
        ...(req.recommendation ? { recommendation: req.recommendation } : {}),
      },
      parameters: req.parameters,
      sensitiveActivities: reading.sensitiveActivities,
      agentAppIds: reading.agentAppIds,
      ...(rejected ? { previousAttempt: previousAttempt(rejected, req.id) } : {}),
    };
    return [req.id, await deps.drafter(request)];
  }

  // Drafts run in parallel; one LLM failure fails the submission (ingest answers 503, nothing stored).
  const replies = await Promise.all(automated.map(draftRequirement));
  const notAutomatable = new Map(
    replies.flatMap(([id, reply]) => ("automatable" in reply ? [[id, reply.reason]] : [])),
  );
  const drafted = replies.flatMap(([id, reply]): [string, RequirementDraft][] =>
    "automatable" in reply ? [] : [[id, reply]],
  );
  const draftsById = new Map(drafted);

  const summaries = control.requirements.map((req): RequirementSummary => {
    const draft = draftsById.get(req.id);
    if (!draft) {
      const llmReason = notAutomatable.get(req.id);
      const reason =
        llmReason === undefined ? manualReason : `The LLM found it not automatable: ${llmReason}`;
      return { requirementId: req.id, controlId: control.id, automated: false, reason };
    }
    const usesClef = draft.requirement.uses_clef;
    return {
      requirementId: req.id,
      controlId: control.id,
      automated: true,
      bundleId,
      usesClef,
      clef: usesClef ? (draft.requirement.clef ?? null) : null,
      clefQuestions: usesClef ? draft.clefQuestions : [],
    };
  });
  if (drafted.length === 0) return { draft: null, requirements: summaries };

  const { bundle, failures } = assembleBundle(
    { id: bundleId, control: { "reference-id": reading.catalogId, "entry-id": control.id } },
    drafted,
  );
  const cel = checkBundle({ ...bundle, version: 0 });
  const checks: DraftChecks = {
    failures: [
      ...failures,
      ...automated.flatMap((req) => {
        const draft = draftsById.get(req.id);
        return draft ? policyFailures(req.id, draft.policy, req.parameters) : [];
      }),
      ...declarationFailures(bundle),
      ...cel.failures,
    ],
    tests: cel.tests,
  };
  return {
    draft: { bundle, approvable: checks.failures.length === 0, checks },
    requirements: summaries,
  };
}

function previousAttempt(
  rejected: BundleVersion,
  requirementId: string,
): DraftRequest["previousAttempt"] {
  const requirement = rejected.bundle.requirements[requirementId] ?? {
    uses_clef: false,
    expression: "",
  };
  const tests = rejected.bundle.tests.filter((t) => namesRequirement(t.req, requirementId));
  return {
    version: rejected.version,
    reason: rejected.rejection?.reason ?? "",
    requirement,
    tests,
  };
}
