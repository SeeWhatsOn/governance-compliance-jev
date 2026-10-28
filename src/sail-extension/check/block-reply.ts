import type { FDC3ServerInstance, InstanceID } from "../sail-contract.ts";
import type { RuleVerdict } from "./engine-client.ts";
import type { WatchedActivity } from "./watched-activity.ts";

// The published `jev.decision` wire shape names the rule `rule`; inside the check it is `ruleId`.

/** The context type the check broadcasts when it blocks a message. */
export const DECISION_CONTEXT_TYPE = "jev.decision";

/** The context the check broadcasts when it blocks a message, so apps can show why. */
export type DecisionContext = {
  type: typeof DECISION_CONTEXT_TYPE;
  outcome: "Block";
  /** The rule that blocked it, or null when no rule did (engine down, review missing). */
  rule: string | null;
  score: number | null;
  message: string;
  correlationId: string;
};

function listensFor(contextType: string | string[] | null): boolean {
  if (contextType === null) return true;
  return Array.isArray(contextType)
    ? contextType.includes(DECISION_CONTEXT_TYPE)
    : contextType === DECISION_CONTEXT_TYPE;
}

/**
 * Broadcasts `jev.decision` on the sender's user channel, the way Sail's broadcast handler
 * delivers any broadcast: to listeners on that channel, or following it, once per app instance,
 * then stored as the channel's context. A sender on no channel has no one to tell, so it's logged.
 */
function broadcastDecision(
  instance: FDC3ServerInstance,
  from: InstanceID,
  context: DecisionContext,
): void {
  const channelId = instance.getCurrentChannel(from)?.id;
  if (!channelId) {
    instance.log(`[jev] ${context.message} (sender is on no channel, so no jev.decision)`);
    return;
  }
  const recipients = new Set(
    instance
      .getContextListeners()
      .filter(
        (r) =>
          r.channelId === channelId ||
          (r.channelId === null && instance.getCurrentChannel(r.instanceId)?.id === channelId),
      )
      .filter((r) => listensFor(r.contextType))
      .map((r) => r.instanceId),
  );
  for (const to of recipients) {
    void instance.post(
      {
        meta: { eventUuid: instance.createUUID(), timestamp: new Date() },
        type: "broadcastEvent",
        payload: { channelId, context },
      },
      to,
    );
  }
  const appId = instance.getInstanceDetails(from)?.appId ?? "unknown";
  instance.updateChannelContext(channelId, context, { source: { appId, instanceId: from } });
}

/**
 * Refuses a watched message: answers the sender with an FDC3 error in place of Sail's handler,
 * then broadcasts the readable reason as `jev.decision`, since FDC3 error codes can't carry it.
 */
export async function blockMessage(
  instance: FDC3ServerInstance,
  watched: WatchedActivity,
  from: InstanceID,
  reason: RuleVerdict,
): Promise<void> {
  await instance.post(
    {
      meta: {
        responseUuid: instance.createUUID(),
        requestUuid: watched.requestUuid,
        timestamp: new Date(),
      },
      type: watched.responseType,
      payload: { error: watched.errorCode },
    },
    from,
  );
  broadcastDecision(instance, from, {
    type: DECISION_CONTEXT_TYPE,
    outcome: "Block",
    rule: reason.ruleId,
    score: reason.score,
    message: reason.message,
    correlationId: watched.requestUuid,
  });
}
