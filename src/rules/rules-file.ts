import { z } from "zod";
import { flagDuplicateRuleIds, ruleSchema, thresholdsSchema } from "./rule-set.ts";

// The rules file: what the Gemara skill hands back and the user pastes into the Sail settings screen.
// `schemas/rules-file.schema.json` is generated from this schema, so both sides share one contract.
// After changing it, regenerate the JSON with `bun run schema`.

/** The zod schema for a rules file. Its rules are the `JevRule`s that `POST /decide` takes. */
export const rulesFileSchema = z
  .object({
    name: z.string().min(1).describe("Short name the user gave these rules"),
    rulesHash: z
      .string()
      .regex(/^sha256:[0-9a-f]{64}$/)
      .describe("sha256 of the rules array as JSON, so a decision can name the rules that ran"),
    watch: z
      .object({
        sourceAppIds: z.array(z.string().min(1)).describe("FDC3 app ids whose actions are checked"),
        intents: z.array(z.string().min(1)).describe("FDC3 intents that are checked"),
        contextTypes: z.array(z.string().min(1)).describe("FDC3 context types that are checked"),
      })
      .strict()
      .describe(
        "Which agent actions to check. Suggested from the Gemara; the user confirms it in Sail",
      ),
    rules: z
      .array(
        // Strict, unlike `POST /decide`, which drops unknown fields.
        ruleSchema
          .extend({
            thresholds: thresholdsSchema
              .strict()
              .describe("Scores at or above which the rule gives Block or Review"),
          })
          .strict(),
      )
      .min(1)
      .superRefine(flagDuplicateRuleIds)
      .describe("Rule ids must be unique within the file"),
  })
  .strict()
  .meta({ title: "Jev rules file" });

/** A rules file, as pasted into the Sail settings screen. */
export type RulesFile = z.infer<typeof rulesFileSchema>;

/** The rules file contract as JSON Schema, the form written to `schemas/rules-file.schema.json`. */
export function rulesFileJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(rulesFileSchema);
}
