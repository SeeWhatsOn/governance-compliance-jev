import { isJsonObject, type JsonObject } from "./json-object.ts";
import { objects, text, typeOf } from "./read-gemara.ts";
import type { RulesFile } from "./rules-file.ts";

// Suggests which agent actions a rules file should watch. Gemara has no FDC3 fields, so this reads
// what the user wrote: the policy's in-scope technologies and the FDC3 names in the requirements.
// It is only a suggestion; the user confirms it in the Sail settings screen.

// "demo.SubmitOrders": a namespace, then a PascalCase intent name.
const intentPattern = /\b[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)*\.[A-Z][A-Za-z0-9]*\b/g;
// "fdc3.chat.message": FDC3 context types are lower camelCase segments after "fdc3".
const contextTypePattern = /\bfdc3(?:\.[a-z][A-Za-z0-9]*)+\b/g;
// A bare intent ("ViewChart") counts only as a whole policy value, where it can't be an ordinary word.
const bareIntentPattern = /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+$/;

/** The suggested watch list for these documents: source apps, intents and context types. */
export function suggestWatch(documents: readonly JsonObject[]): RulesFile["watch"] {
  const requirementText = documents
    .filter((doc) => typeOf(doc) === "ControlCatalog")
    .flatMap((catalog) => objects(catalog.controls))
    .flatMap((control) => objects(control["assessment-requirements"]))
    .flatMap((requirement) => [text(requirement.text), text(requirement.recommendation)])
    .join("\n");
  const policies = documents.filter((doc) => typeOf(doc) === "Policy");
  const policyValues = policies.flatMap(acceptedValues);
  const allText = [requirementText, ...policyValues].join("\n");

  return {
    sourceAppIds: sourceAppsFor(policies, requirementText),
    intents: unique([
      ...(allText.match(intentPattern) ?? []),
      ...policyValues.filter((value) => bareIntentPattern.test(value)),
    ]),
    contextTypes: unique(allText.match(contextTypePattern) ?? []),
  };
}

// In-scope technologies the requirements name ("AI Portfolio Assistant" for ai-portfolio-assistant).
// When none is named, all of them, so the user has something to prune rather than nothing.
function sourceAppsFor(policies: readonly JsonObject[], requirementText: string): string[] {
  const technologies = unique(
    policies.flatMap((policy) => {
      const scope = isJsonObject(policy.scope) ? policy.scope : {};
      const inScope = isJsonObject(scope.in) ? scope.in : {};
      return Array.isArray(inScope.technologies) ? inScope.technologies.map(String) : [];
    }),
  );
  const words = requirementText.toLowerCase();
  const named = technologies.filter((id) => words.includes(id.toLowerCase().replaceAll("-", " ")));
  return named.length > 0 ? named : technologies;
}

function acceptedValues(policy: JsonObject): string[] {
  const adherence = isJsonObject(policy.adherence) ? policy.adherence : {};
  return objects(adherence["assessment-plans"])
    .flatMap((plan) => objects(plan.parameters))
    .flatMap((parameter) =>
      Array.isArray(parameter["accepted-values"]) ? parameter["accepted-values"].map(String) : [],
    );
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * One rules file per kind of watched action. A broadcast has no intent, so a rule set that lists
 * intents never matches a broadcast; when the watch names both intents and context types, the same
 * rules go out twice, once watching each, so both kinds of action are checked.
 */
export function splitWatchByKind(file: RulesFile): RulesFile[] {
  const { intents, contextTypes } = file.watch;
  if (intents.length === 0 || contextTypes.length === 0) return [file];
  return [
    { ...file, name: `${file.name} (intents)`, watch: { ...file.watch, contextTypes: [] } },
    { ...file, name: `${file.name} (context types)`, watch: { ...file.watch, intents: [] } },
  ];
}
