import { isCelError, run, type CelInput } from "@bufbuild/cel";
import { compileRequirement } from "./compile-bundle.ts";
import {
  requirementResults,
  type RequirementResult,
  type RuleBundle,
} from "../../rule-bundles/rule-bundle.ts";

/** Why CEL could not evaluate: a declared input was not supplied, or anything else that went wrong. */
export type EvaluationErrorKind = "missing-input" | "failed";

/** A requirement's result, or why it could not be evaluated. */
export type Evaluation =
  | { ok: true; result: RequirementResult }
  | { ok: false; kind: EvaluationErrorKind; error: string };

function isRequirementResult(value: unknown): value is RequirementResult {
  return requirementResults.some((result) => result === value);
}

/** Runs one requirement's CEL expression against declared inputs plus the bundle's policy. */
export function evaluateRequirement(
  bundle: RuleBundle,
  requirementId: string,
  input: Record<string, unknown>,
): Evaluation {
  // Compile first: CEL short-circuits, so an undeclared name could otherwise go unnoticed at run time.
  const compileError = compileRequirement(bundle, requirementId);
  if (compileError !== undefined) return { ok: false, kind: "failed", error: compileError };
  const expression = bundle.requirements[requirementId]?.expression ?? "";

  const policy = toCelInput(bundle.policy);
  if (policy === undefined)
    return {
      ok: false,
      kind: "failed",
      error: `Bundle ${bundle.id} policy holds a value CEL cannot read`,
    };
  const bindings: Record<string, CelInput> = { policy };

  // Bind only declared inputs, so an undeclared name in the expression stays unresolved.
  for (const name of Object.keys(bundle.declarations)) {
    if (!(name in input)) continue;
    const value = toCelInput(input[name]);
    if (value === undefined)
      return { ok: false, kind: "failed", error: `Input "${name}" holds a value CEL cannot read` };
    bindings[name] = value;
  }

  let output: ReturnType<typeof run>;
  try {
    output = run(expression, bindings);
  } catch (error) {
    // Already compiled, so this is a backstop: the decision path must get an error, never a throw.
    return {
      ok: false,
      kind: "failed",
      error: `${requirementId}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (isCelError(output)) {
    // CEL reports a declared name with no bound value as an "unresolved attribute".
    const kind = output.message.includes("unresolved attribute") ? "missing-input" : "failed";
    return { ok: false, kind, error: `${requirementId}: ${output.message}` };
  }
  if (!isRequirementResult(output)) {
    return {
      ok: false,
      kind: "failed",
      error: `${requirementId}: expression must return ${requirementResults.join(", ")}`,
    };
  }
  return { ok: true, result: output };
}

/** Narrows JSON-like data to a CEL input; undefined when it holds something CEL can't read. */
function toCelInput(value: unknown): CelInput | undefined {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    const items: CelInput[] = [];
    for (const item of value) {
      const converted = toCelInput(item);
      if (converted === undefined) return undefined;
      items.push(converted);
    }
    return items;
  }
  if (typeof value === "object") {
    const entries: { [key: string]: CelInput } = {};
    for (const [key, item] of Object.entries(value)) {
      const converted = toCelInput(item);
      if (converted === undefined) return undefined;
      entries[key] = converted;
    }
    return entries;
  }
  return undefined;
}
