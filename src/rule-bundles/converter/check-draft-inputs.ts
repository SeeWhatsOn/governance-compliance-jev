import type { DraftBundle } from "../store/rule-store.ts";
import type { DraftParameter } from "./llm-drafter.ts";

// The converter's own rules for what a drafted bundle may read. CEL compile only checks that a name
// is declared; these check that each declaration is something the engine will actually supply, and
// that every policy value is the one the Gemara policy sets.

// docs/spec.md "CEL": inputs are actor, intent, context, facts (from Clef) and policy.
const inputRoots = ["actor", "intent", "context", "facts", "policy"] as const;

// What the engine fills in from a decision request (docs/spec.md "Decision request"): source app,
// its actor type, the intent name and the optional target app. `context.*` is the open FDC3 context.
const engineSuppliedInputs = [
  "actor.type",
  "actor.app_id",
  "intent.name",
  "intent.target_app_id",
] as const;

/** Problems with the bundle's declarations: unknown roots, actor/intent fields the engine doesn't supply, facts with no Clef question. */
export function declarationFailures(
  bundle: Pick<DraftBundle, "declarations" | "clef_questions">,
): string[] {
  const questionIds = new Set(
    Object.values(bundle.clef_questions ?? {}).flatMap((set) => set.map((q) => q.id)),
  );
  const failures: string[] = [];
  for (const name of Object.keys(bundle.declarations)) {
    const [root, ...rest] = name.split(".");
    if (!inputRoots.some((allowed) => allowed === root)) {
      failures.push(`Declares "${name}", but inputs must start with ${listOf(inputRoots, "or")}`);
    } else if (
      (root === "actor" || root === "intent") &&
      !engineSuppliedInputs.some((known) => known === name)
    ) {
      failures.push(
        `Declares "${name}", but the engine only supplies ${listOf(engineSuppliedInputs, "and")}`,
      );
    } else if (root === "facts" && !questionIds.has(rest.join("."))) {
      failures.push(
        `Declares "${name}", but no Clef question in the bundle has id "${rest.join(".")}"`,
      );
    }
  }
  return failures;
}

/**
 * Problems with one requirement's drafted policy: a key that isn't one of its Gemara parameters, or a value
 * that differs from that parameter's accepted-values. Keys are parameter ids in snake_case (`blocked-intents`
 * is `policy.blocked_intents`), since CEL can't read a kebab-case key with a dot.
 */
export function policyFailures(
  requirementId: string,
  policy: Record<string, unknown>,
  parameters: DraftParameter[],
): string[] {
  const failures: string[] = [];
  for (const [key, value] of Object.entries(policy)) {
    const parameter = parameters.find((p) => policyKeyFor(p.id) === key);
    if (!parameter) {
      const known =
        parameters.length > 0 ? `it has ${parameters.map((p) => p.id).join(", ")}` : "it has none";
      failures.push(
        `${requirementId}: policy.${key} is not a Gemara parameter of this requirement (${known})`,
      );
    } else if (!matchesAcceptedValues(value, parameter.values)) {
      failures.push(
        `${requirementId}: policy.${key} is ${JSON.stringify(value)}, ` +
          `but Gemara parameter ${parameter.id} accepts ${JSON.stringify(parameter.values)}`,
      );
    }
  }
  return failures;
}

function policyKeyFor(parameterId: string): string {
  return parameterId.replaceAll("-", "_");
}

// A list matches item by item; a single accepted value may also be drafted as a plain value (a threshold).
function matchesAcceptedValues(value: unknown, accepted: unknown[]): boolean {
  if (Array.isArray(value)) {
    return (
      value.length === accepted.length && value.every((item, i) => sameScalar(item, accepted[i]))
    );
  }
  return accepted.length === 1 && sameScalar(value, accepted[0]);
}

// Gemara accepted-values are strings ("0.9"), while CEL needs typed values (0.9), so compare as text.
function sameScalar(a: unknown, b: unknown): boolean {
  const scalar = (v: unknown) =>
    typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  return scalar(a) && scalar(b) && String(a) === String(b);
}

// "a, b, c or d"
function listOf(items: readonly string[], last: "and" | "or"): string {
  return `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}`;
}
