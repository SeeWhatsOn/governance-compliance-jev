import { isJsonObject, type JsonObject } from "./json-object.ts";
import { defaultThresholds, type JevRule, type ManualRequirement } from "./rule-set.ts";

// Turns schema-valid Gemara into Jev rules in code, with no LLM, so the same Gemara always gives the
// same rules. Each assessment requirement in a ControlCatalog becomes one Clef question; a Policy's
// assessment plan adds its parameter values to the question and can mark the requirement Manual.
// The schema has already been checked, so reading only narrows types.

/** The converted rules and the Manual requirements set aside, or why nothing could be converted. */
export type Conversion =
  | { ok: true; rules: JevRule[]; manual: ManualRequirement[] }
  | { ok: false; error: string };

type Plan = { values: string[]; manual: boolean };

/** Converts every ControlCatalog requirement in `documents` to a Jev rule, using any Policy's plans. */
export function convertGemara(documents: readonly JsonObject[]): Conversion {
  const catalogs = documents.filter((doc) => typeOf(doc) === "ControlCatalog");
  if (catalogs.length === 0)
    return {
      ok: false,
      error: "Send at least one ControlCatalog: its assessment requirements become the rules",
    };
  const plans = readPlans(documents.filter((doc) => typeOf(doc) === "Policy"));

  const rules: JevRule[] = [];
  const manual: ManualRequirement[] = [];
  const seen = new Set<string>();
  for (const control of catalogs.flatMap((catalog) => objects(catalog.controls))) {
    const controlId = text(control.id);
    for (const requirement of objects(control["assessment-requirements"])) {
      const id = text(requirement.id);
      if (seen.has(id)) return { ok: false, error: `Requirement id ${id} appears more than once` };
      seen.add(id);
      const plan = plans.get(id) ?? { values: [], manual: false };
      if (plan.manual) {
        manual.push({ id, controlId, text: text(requirement.text) });
        continue;
      }
      const question = questionFor(id, text(requirement.text), plan.values);
      rules.push({ id, controlId, question, thresholds: defaultThresholds });
    }
  }
  if (rules.length === 0)
    return {
      ok: false,
      error: "No requirement can be checked automatically: every one is marked Manual",
    };
  return { ok: true, rules, manual };
}

// Clef scores how likely the answer is "yes", so the question asks whether the action breaks the rule.
function questionFor(id: string, requirement: string, values: string[]): string {
  const lines = [
    "Does this FDC3 action break the rule below? Answer no when the rule does not apply to it.",
    `Rule ${id}: ${requirement}`,
  ];
  if (values.length > 0) lines.push("Policy values:", ...values.map((value) => `- ${value}`));
  return lines.join("\n");
}

// Assessment plans keyed by requirement id: the parameter values as "Label (id): a, b", and whether a
// person must check it (some method is Manual and none is Automated).
function readPlans(policies: readonly JsonObject[]): Map<string, Plan> {
  const plans = new Map<string, Plan>();
  for (const policy of policies) {
    const adherence = isJsonObject(policy.adherence) ? policy.adherence : {};
    for (const plan of objects(adherence["assessment-plans"])) {
      const modes = objects(plan["evaluation-methods"]).map((method) => method.mode);
      const values = objects(plan.parameters).map((parameter) => {
        const accepted = Array.isArray(parameter["accepted-values"])
          ? parameter["accepted-values"].map(String)
          : [];
        return `${text(parameter.label)} (${text(parameter.id)}): ${accepted.join(", ")}`;
      });
      const manual = modes.includes("Manual") && !modes.includes("Automated");
      plans.set(text(plan["requirement-id"]), { values, manual });
    }
  }
  return plans;
}

function typeOf(doc: JsonObject): unknown {
  return isJsonObject(doc.metadata) ? doc.metadata.type : undefined;
}

function objects(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter(isJsonObject) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
