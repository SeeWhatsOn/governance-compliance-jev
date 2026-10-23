import type { GemaraSubmission } from "../ingest/gemara-converter.ts";
import { isJsonObject, type JsonObject } from "../json-object.ts";
import type { DraftParameter, DraftRequest } from "./llm-drafter.ts";

// Reads the parts of schema-valid Gemara the converter needs. The schema has already been checked,
// so this only narrows types; anything missing reads as empty rather than failing.

/** One assessment requirement, with its policy parameters and whether the policy marks it Manual. */
export type GemaraRequirement = {
  id: string;
  text: string;
  recommendation?: string;
  parameters: DraftParameter[];
  manual: boolean;
  /** Sensitive activities (FDC3 intents or context types) the requirement applies to; the router matches on these. */
  applicability: string[];
  /** Id of the policy assessment plan for this requirement, when the policy has one. */
  planId?: string;
};

/** One control and its assessment requirements. */
export type GemaraControl = {
  id: string;
  title: string;
  objective: string;
  requirements: GemaraRequirement[];
};

/** What the converter reads from a submission. */
export type GemaraReading = {
  catalogId: string;
  controls: GemaraControl[];
  sensitiveActivities: DraftRequest["sensitiveActivities"];
  agentAppIds: string[];
};

function objects(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

type Plan = { parameters: DraftParameter[]; manual: boolean; planId?: string };

/** Policy assessment plans keyed by requirement id. */
function readPlans(policy: JsonObject): Map<string, Plan> {
  const adherence = isJsonObject(policy.adherence) ? policy.adherence : {};
  const plans = new Map<string, Plan>();
  for (const plan of objects(adherence["assessment-plans"])) {
    const modes = objects(plan["evaluation-methods"]).map((method) => method.mode);
    const parameters = objects(plan.parameters).map((p) => ({
      id: trimmedString(p.id),
      label: trimmedString(p.label),
      description: trimmedString(p.description),
      values: Array.isArray(p["accepted-values"]) ? p["accepted-values"] : [],
    }));
    // Manual only when a person must check it: some method is Manual and none is Automated.
    const manual = modes.includes("Manual") && !modes.includes("Automated");
    const planId = trimmedString(plan.id);
    plans.set(trimmedString(plan["requirement-id"]), {
      parameters,
      manual,
      ...(planId ? { planId } : {}),
    });
  }
  return plans;
}

/** Controls, requirements, plans, sensitive activities and agent app ids from the three documents. */
export function readGemaraControls(gemara: GemaraSubmission): GemaraReading {
  const plans = readPlans(gemara.policy);
  const metadata = isJsonObject(gemara.controlCatalog.metadata)
    ? gemara.controlCatalog.metadata
    : {};
  const controls = objects(gemara.controlCatalog.controls).map((control): GemaraControl => ({
    id: trimmedString(control.id),
    title: trimmedString(control.title),
    objective: trimmedString(control.objective),
    requirements: objects(control["assessment-requirements"]).map((req): GemaraRequirement => {
      const id = trimmedString(req.id);
      const recommendation = trimmedString(req.recommendation);
      const plan = plans.get(id) ?? { parameters: [], manual: false };
      return {
        id,
        text: trimmedString(req.text),
        ...(recommendation ? { recommendation } : {}),
        applicability: strings(req.applicability),
        ...plan,
      };
    }),
  }));
  const scope =
    isJsonObject(gemara.policy.scope) && isJsonObject(gemara.policy.scope.in)
      ? gemara.policy.scope.in
      : {};
  return {
    catalogId: trimmedString(metadata.id),
    controls,
    sensitiveActivities: objects(gemara.sensitiveActivities.capabilities).map((c) => ({
      id: trimmedString(c.id),
      title: trimmedString(c.title),
      description: trimmedString(c.description),
    })),
    agentAppIds: strings(scope.technologies),
  };
}
