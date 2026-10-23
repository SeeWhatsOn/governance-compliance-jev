import { z } from "zod";
import { isJsonObject, type JsonObject } from "../../rule-bundles/json-object.ts";

// The body of POST /decisions: one FDC3 activity Sail intercepted. The caller never sends an actor
// type; the engine works it out from the source app ID (see actor-type.ts).

const common = {
  sourceAppId: z.string().trim().min(1),
  // Kept as any JSON here: a malformed context is routed as unknown, not rejected (spec "Routing").
  context: z.unknown(),
  correlationId: z.string().trim().min(1),
};

const requestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("raiseIntent"),
    intent: z.string().trim().min(1),
    targetAppId: z.string().trim().min(1).optional(),
    ...common,
  }),
  z.object({ kind: z.literal("broadcast"), ...common }),
]);

/** One FDC3 activity to decide on: a raised intent (with optional target app) or a broadcast. */
export type ActivityRequest =
  | {
      kind: "raiseIntent";
      sourceAppId: string;
      intent: string;
      targetAppId?: string;
      context: unknown;
      correlationId: string;
    }
  | { kind: "broadcast"; sourceAppId: string; context: unknown; correlationId: string };

/** The intent an activity raised, or null for a broadcast. */
export function intentOf(activity: ActivityRequest): string | null {
  return activity.kind === "raiseIntent" ? activity.intent : null;
}

/** "demo.SubmitOrders" for a raised intent, "broadcast of fdc3.instrument" for a broadcast. */
export function describeActivity(activity: ActivityRequest): string {
  if (activity.kind === "raiseIntent") return activity.intent;
  const type = isJsonObject(activity.context) ? activity.context.type : undefined;
  return `broadcast of ${typeof type === "string" ? type : "an unknown context"}`;
}

/** Reads a decision request body, or explains what is wrong with it. */
export function readActivityRequest(
  body: JsonObject,
): { ok: true; request: ActivityRequest } | { ok: false; error: string } {
  const parsed = requestSchema.safeParse(body);
  if (parsed.success) return { ok: true, request: parsed.data };
  const issues = parsed.error.issues.map(
    (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`,
  );
  return { ok: false, error: `Bad decision request. ${issues.join("; ")}` };
}
