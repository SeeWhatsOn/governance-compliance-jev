import type { LiveRule } from "../routing/live-rules.ts";

/** Who raised an activity, as CEL sees it in `actor.type`. */
export type ActorType = "agent" | "human";

// Agent app IDs live in Gemara policy, so changes are versioned and approved. The caller never gets to say.

/** An app is an agent when the approved policy of any live bundle lists it; anything else is human. */
export function actorTypeOf(appId: string, rules: readonly LiveRule[]): ActorType {
  return rules.some((rule) => rule.agentAppIds.includes(appId)) ? "agent" : "human";
}
