import { z } from "zod";
import { isJsonObject, type JsonObject } from "../rule-sets/json-object.ts";
import type { JevRule } from "../rule-sets/rule-set.ts";
import { rulesHash } from "../rule-sets/rules-hash.ts";

// The body of POST /decide: the rules to run and one FDC3 activity the middleware intercepted.
// The engine keeps no rules, so every check brings its own.

const common = {
  sourceAppId: z.string().trim().min(1),
  // Any JSON: Clef reads it as it is, and the rules judge whether it matters.
  context: z.unknown(),
  correlationId: z.string().trim().min(1),
};

const activitySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("raiseIntent"),
    intent: z.string().trim().min(1),
    targetAppId: z.string().trim().min(1).optional(),
    ...common,
  }),
  z.object({ kind: z.literal("broadcast"), ...common }),
]);

const score = z.number().min(0).max(1);

const ruleSchema = z.object({
  id: z.string().trim().min(1),
  controlId: z.string().trim().min(1),
  question: z.string().trim().min(1),
  thresholds: z
    .object({ block: score, review: score })
    .refine((t) => t.review <= t.block, "review must not be above block"),
});

const rulesSchema = z
  .array(ruleSchema)
  .min(1, "send at least one rule")
  .superRefine((rules, ctx) => {
    // Rule ids are Clef question ids, so a repeat would make two rules share one score.
    const seen = new Set<string>();
    for (const [index, rule] of rules.entries()) {
      if (seen.has(rule.id))
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: `duplicate rule id ${rule.id}`,
        });
      seen.add(rule.id);
    }
  });

const requestSchema = z.object({ rules: rulesSchema, activity: activitySchema });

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

/** A checked decide request: the rules, what they hash to as sent, and the activity. */
export type DecideRequest = { rules: JevRule[]; rulesHash: string; activity: ActivityRequest };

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

/** Reads a decide request body, or explains what is wrong with it. */
export function readDecideRequest(
  body: JsonObject,
): { ok: true; request: DecideRequest } | { ok: false; error: string } {
  const parsed = requestSchema.safeParse(body);
  if (parsed.success) {
    const { rules, activity } = parsed.data;
    // Hash the rules as sent, not as parsed: parsing drops unknown fields and trims text.
    return { ok: true, request: { rules, activity, rulesHash: rulesHash(body.rules) } };
  }
  const issues = parsed.error.issues.map(
    (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`,
  );
  return { ok: false, error: `Bad decision request. ${issues.join("; ")}` };
}
