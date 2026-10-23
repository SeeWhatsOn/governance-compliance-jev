import { parse } from "@bufbuild/cel";
import type { RuleBundle } from "../../rule-bundles/rule-bundle.ts";

// @bufbuild/cel 0.6.1 has no usable type checker, so "compile" means parse and reject undeclared names.
// Types are not checked; the bundle's own tests catch type mistakes (docs/adr/0003-cel-name-check.md).

/** One requirement that failed to compile. */
export type CompileFailure = { requirementId: string; error: string };

// Derived from parse() so we don't import the transitive @bufbuild/cel-spec package.
type Expr = NonNullable<ReturnType<typeof parse>["expr"]>;

/** Compiles every requirement in the bundle; an empty list means all compiled. */
export function compileBundle(bundle: RuleBundle): CompileFailure[] {
  const failures: CompileFailure[] = [];
  for (const requirementId of Object.keys(bundle.requirements)) {
    const error = compileRequirement(bundle, requirementId);
    if (error !== undefined) failures.push({ requirementId, error });
  }
  return failures;
}

/** Compiles one requirement's expression; returns the error, or undefined when it compiles. */
export function compileRequirement(bundle: RuleBundle, requirementId: string): string | undefined {
  const requirement = bundle.requirements[requirementId];
  if (!requirement) return `Bundle ${bundle.id} has no requirement "${requirementId}"`;

  let root: Expr | undefined;
  try {
    root = parse(requirement.expression).expr;
  } catch (error) {
    return `${requirementId}: ${error instanceof Error ? error.message : String(error)}`;
  }

  const known = new Set([
    ...Object.keys(bundle.declarations),
    ...Object.keys(bundle.policy).map((key) => `policy.${key}`),
  ]);
  const references: string[] = [];
  collectFreeReferences(root, new Set(), references);
  // A reference is fine when it, or a dotted prefix of it, is known (e.g. `context.type` under a declared `context`).
  const undeclared = references.find(
    (reference) =>
      !reference.split(".").some((_, i, parts) => known.has(parts.slice(0, i + 1).join("."))),
  );
  return undeclared === undefined
    ? undefined
    : `${requirementId}: undeclared variable "${undeclared}"`;
}

// `a.b.c` as one dotted name when it is a plain identifier chain, otherwise undefined.
function qualifiedName(expr: Expr): string | undefined {
  const kind = expr.exprKind;
  if (kind.case === "identExpr") return kind.value.name;
  if (kind.case === "selectExpr" && kind.value.operand) {
    const base = qualifiedName(kind.value.operand);
    return base === undefined ? undefined : `${base}.${kind.value.field}`;
  }
  return undefined;
}

// Walks the AST, collecting names that are not bound by a macro (e.g. `i` in `list.exists(i, ...)`).
function collectFreeReferences(expr: Expr | undefined, bound: Set<string>, out: string[]): void {
  if (!expr) return;
  const name = qualifiedName(expr);
  if (name !== undefined) {
    const head = name.split(".")[0] ?? name;
    if (!bound.has(head)) out.push(name);
    return;
  }
  const kind = expr.exprKind;
  switch (kind.case) {
    case "selectExpr":
      collectFreeReferences(kind.value.operand, bound, out);
      return;
    case "callExpr":
      collectFreeReferences(kind.value.target, bound, out);
      for (const arg of kind.value.args) collectFreeReferences(arg, bound, out);
      return;
    case "listExpr":
      for (const element of kind.value.elements) collectFreeReferences(element, bound, out);
      return;
    case "structExpr":
      for (const entry of kind.value.entries) {
        if (entry.keyKind.case === "mapKey") collectFreeReferences(entry.keyKind.value, bound, out);
        collectFreeReferences(entry.value, bound, out);
      }
      return;
    case "comprehensionExpr": {
      const loop = kind.value;
      collectFreeReferences(loop.iterRange, bound, out);
      collectFreeReferences(loop.accuInit, bound, out);
      const inner = new Set([
        ...bound,
        loop.iterVar,
        loop.accuVar,
        ...(loop.iterVar2 ? [loop.iterVar2] : []),
      ]);
      for (const part of [loop.loopCondition, loop.loopStep, loop.result])
        collectFreeReferences(part, inner, out);
      return;
    }
  }
}
