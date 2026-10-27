import type { ActivityRequest } from "../../decisions/decide-request.ts";
import type { ReceivableMessage } from "../sail-contract.ts";

// Turns the DACP messages the check watches into the engine's activity shape. Field names come
// from FDC3 BrowserTypes; the same fields exist in FDC3 2.2 and 3.0. Every other message type
// (heartbeats, listeners, channel joins, and so on) is left alone.

/** A watched message, read: what the engine sees, and how to answer the app if it's refused. */
export type WatchedActivity = {
  activity: ActivityRequest;
  /** The context's `type`, for watch matching; null when the context has none. */
  contextType: string | null;
  requestUuid: string;
  /** The response Sail's handler would send, e.g. `broadcastResponse`. */
  responseType: string;
  /** The FDC3 error code a refusal carries. FDC3 errors are a fixed list, so no reason text fits. */
  errorCode: string;
};

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value !== null && typeof value === "object" ? (value as Fields) : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/**
 * Reads a `raiseIntentRequest` or `broadcastRequest` from `sourceAppId`, or returns null for any
 * other message, or one too malformed to check (Sail's own handler then answers it).
 */
export function watchedActivity(
  message: ReceivableMessage,
  sourceAppId: string,
): WatchedActivity | null {
  const { meta, payload } = message as { meta?: unknown; payload?: unknown };
  const requestUuid = text(fields(meta).requestUuid);
  const { context, intent, app } = fields(payload);
  if (!requestUuid) return null;
  const contextType = text(fields(context).type) ?? null;
  const common = { sourceAppId, context, correlationId: requestUuid };

  if (message.type === "raiseIntentRequest") {
    const intentName = text(intent);
    if (!intentName) return null;
    const targetAppId = text(fields(app).appId);
    return {
      activity: {
        kind: "raiseIntent",
        ...common,
        intent: intentName,
        ...(targetAppId ? { targetAppId } : {}),
      },
      contextType,
      requestUuid,
      responseType: "raiseIntentResponse",
      // ResolveError has no "denied"; IntentDeliveryFailed is the closest fixed code.
      errorCode: "IntentDeliveryFailed",
    };
  }
  if (message.type === "broadcastRequest") {
    return {
      activity: { kind: "broadcast", ...common },
      contextType,
      requestUuid,
      responseType: "broadcastResponse",
      errorCode: "AccessDenied",
    };
  }
  return null;
}
