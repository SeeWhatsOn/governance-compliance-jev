import { z } from "zod";
import { isJsonObject } from "../../rule-bundles/json-object.ts";

// A hand-written check of the FDC3 2.2 context schema (context.schema.json plus the required fields of
// the standard types the engine sees most), with zod rather than a JSON Schema validator and the
// vendored FDC3 schemas: no new package for now. Custom types (`demo.*`) have no published schema,
// so only the base context rules apply to them.

/** A context's FDC3 type, or why it is not a valid FDC3 context (its type, when it has one, is kept for routing). */
export type Fdc3ContextCheck =
  | { valid: true; type: string }
  | { valid: false; type: string | null; problem: string };

const ids = z.record(z.string(), z.string());
const typed = (type: string) => z.looseObject({ type: z.literal(type) });
const anyContext = z.looseObject({ type: z.string() });

// context.schema.json: `type` required; `name` a string; `id` an object of string values.
const baseContext = z.looseObject({
  type: z.string().trim().min(1),
  name: z.string().optional(),
  id: ids.optional(),
});

const fdc3Message = typed("fdc3.message").extend({
  text: z
    .looseObject({ "text/plain": z.string().optional(), "text/markdown": z.string().optional() })
    .optional(),
});

// The required fields of standard types, from their FDC3 2.2 schemas. The chat room is only checked
// for its type: Sail's chat rooms carry their id under other names.
const standardShapes: Record<string, z.ZodType> = {
  "fdc3.instrument": typed("fdc3.instrument").extend({ id: ids }),
  "fdc3.instrumentList": typed("fdc3.instrumentList").extend({ instruments: z.array(anyContext) }),
  "fdc3.contact": typed("fdc3.contact").extend({ id: ids }),
  "fdc3.contactList": typed("fdc3.contactList").extend({ contacts: z.array(anyContext) }),
  "fdc3.message": fdc3Message,
  "fdc3.chat.message": typed("fdc3.chat.message").extend({
    chatRoom: typed("fdc3.chat.room"),
    message: fdc3Message,
  }),
  "fdc3.chat.room": typed("fdc3.chat.room").extend({ providerName: z.string(), id: ids }),
  "fdc3.orderList": typed("fdc3.orderList").extend({ orders: z.array(anyContext) }),
  "fdc3.tradeList": typed("fdc3.tradeList").extend({ trades: z.array(anyContext) }),
  "fdc3.position": typed("fdc3.position").extend({ instrument: anyContext, holding: z.number() }),
  "fdc3.portfolio": typed("fdc3.portfolio").extend({ positions: z.array(anyContext) }),
};

/** Checks a context against the FDC3 context schema; an invalid one is routed as unknown (spec "Routing" step 1). */
export function fdc3ContextTypeOf(context: unknown): Fdc3ContextCheck {
  if (!isJsonObject(context) || typeof context.type !== "string" || context.type.trim() === "") {
    return {
      valid: false,
      type: null,
      problem: "The context is not an FDC3 context: it needs a string `type`.",
    };
  }
  const type = context.type.trim();
  const shape = standardShapes[type];
  const checked = (shape ? baseContext.and(shape) : baseContext).safeParse(context);
  if (checked.success) return { valid: true, type };
  return {
    valid: false,
    type,
    problem: `The ${type} context is not valid FDC3: ${describeIssues(checked.error)}.`,
  };
}

// e.g. "id: expected record, received undefined"; at most three issues, so the message stays short.
function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map(
      (issue) =>
        `${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message.toLowerCase()}`,
    )
    .join("; ");
}
