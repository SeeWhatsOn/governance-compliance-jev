import { z } from "zod";
import {
  flagDuplicateRuleIds,
  reviewAboveBlockMessage,
  reviewNotAboveBlock,
} from "./rule-checks.ts";

// The rules file: what the Gemara skill hands back and the user pastes into the Sail settings screen.
// `schemas/rules-file.schema.json` is generated from this schema, so both sides share one contract.

const score = z.number().min(0).max(1);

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
        z
          .object({
            id: z.string().min(1).describe("Gemara assessment requirement id"),
            controlId: z.string().min(1),
            question: z.string().min(1).describe("The question Clef scores 0 to 1"),
            thresholds: z
              .object({ block: score, review: score })
              .strict()
              .refine(reviewNotAboveBlock, reviewAboveBlockMessage)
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
