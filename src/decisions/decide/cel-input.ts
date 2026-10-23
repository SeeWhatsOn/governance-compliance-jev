import type { DeclaredType } from "../../rule-bundles/rule-bundle.ts";
import { isJsonObject } from "../../rule-bundles/json-object.ts";
import { intentOf, type ActivityRequest } from "./activity-request.ts";
import type { ActorType } from "./actor-type.ts";

/** Clef scores keyed by question id, read in CEL as `facts.<id>`. Empty when the requirement does not use Clef. */
export type Facts = Record<string, number>;

// `intent.name` and `intent.target_app_id` are "" when absent (a broadcast, no target), as the drafter is told.
// A declared name with no value is left out, so CEL reports it and the requirement goes to Review.

/** The flat, dotted CEL input for one bundle: a value for each declared name the activity has. */
export function celInputFor(
  declarations: Record<string, DeclaredType>,
  activity: ActivityRequest,
  actorType: ActorType,
  facts: Facts,
): Record<string, unknown> {
  const tree = {
    actor: { type: actorType, app_id: activity.sourceAppId },
    intent: {
      name: intentOf(activity) ?? "",
      target_app_id: activity.kind === "raiseIntent" ? (activity.targetAppId ?? "") : "",
    },
    context: activity.context,
    facts,
  };
  const input: Record<string, unknown> = {};
  for (const name of Object.keys(declarations)) {
    const value = valueAt(tree, name.split("."));
    if (value !== undefined) input[name] = value;
  }
  return input;
}

function valueAt(value: unknown, path: string[]): unknown {
  let current = value;
  for (const part of path) {
    if (!isJsonObject(current)) return undefined;
    current = current[part];
  }
  return current;
}
