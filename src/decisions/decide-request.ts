import { z } from "zod";
import { isJsonObject, type JsonObject } from "../rules/json-object.ts";
import { flagDuplicateRuleIds, ruleSchema, type JevRule } from "../rules/rule-set.ts";
import { rulesHash } from "../rules/rules-hash.ts";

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

/** One FDC3 activity to decide on: a raised intent (with optional target app) or a broadcast. */
export type ActivityRequest = z.infer<typeof activitySchema>;

// The engine trims rule text before checking it, so blank text is refused; the rules file keeps
// text as pasted.
function trimRuleText(rule: unknown): unknown {
  if (!isJsonObject(rule)) return rule;
  const trimmed = { ...rule };
  for (const key of ["id", "controlId", "question"]) {
    const value = rule[key];
    if (typeof value === "string") trimmed[key] = value.trim();
  }
  return trimmed;
}

const rulesSchema = z
  .array(z.preprocess(trimRuleText, ruleSchema))
  .min(1, "send at least one rule")
  .superRefine(flagDuplicateRuleIds);

const requestSchema = z.object({ rules: rulesSchema, activity: activitySchema });

/** A checked decide request: the rules, what they hash to as sent, and the activity. */
export type DecideRequest = { rules: JevRule[]; rulesHash: string; activity: ActivityRequest };

/** Reads a decide request body, or explains what is wrong with it. */
export async function readDecideRequest(
  body: JsonObject,
): Promise<{ ok: true; request: DecideRequest } | { ok: false; error: string }> {
  const parsed = requestSchema.safeParse(body);
  if (parsed.success) {
    const { rules, activity } = parsed.data;
    // Hash the rules as sent, not as parsed: parsing drops unknown fields and trims text.
    return { ok: true, request: { rules, activity, rulesHash: await rulesHash(body.rules) } };
  }
  const issues = parsed.error.issues.map(
    (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`,
  );
  return { ok: false, error: `Bad decision request. ${issues.join("; ")}` };
}
