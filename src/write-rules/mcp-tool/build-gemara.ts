import { z } from "zod";
import { GEMARA_VERSION } from "../check-gemara/check-gemara";

// Stable ids are lower-case kebab-case so they survive copying between systems.
const kebabId = z
  .string()
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "use lower-case kebab-case, e.g. apa-ctl-006-execute-prohibit",
  );

/** Whether an activity id is an FDC3 intent name or an FDC3 context type. */
export const activityKinds = ["intent", "contextType"] as const;

/** Which kind of FDC3 activity an id names. */
export type ActivityKind = (typeof activityKinds)[number];

// Gemara has no field for this, so the sensitive-activity catalog files each capability under one of these groups.
/** The capability group that records each activity kind. */
export const activityKindGroups: Record<ActivityKind, { id: string; title: string }> = {
  intent: { id: "fdc3-intents", title: "FDC3 intents" },
  contextType: { id: "fdc3-context-types", title: "FDC3 context types" },
};

const activityShape = z.object({
  id: z
    .string()
    .min(1)
    .describe("FDC3 intent name or context type, e.g. demo.SubmitOrders or fdc3.chat.message"),
  kind: z
    .enum(activityKinds)
    .default("intent")
    .describe("intent for a raised intent; contextType for a context sent or broadcast"),
  title: z.string().min(1),
  description: z.string().min(1),
});

/** Input shape for one structured rule, as the Ten Factor skill hands it over. */
export const structuredControlShape = {
  sensitiveActivity: activityShape.describe("The agent action this control governs"),
  owner: z
    .object({
      name: z.string().trim().min(1).describe("Named person or role accountable for the control"),
      email: z.string().optional(),
    })
    .describe("The one named owner of the control"),
  agentAppIds: z
    .array(z.string().min(1))
    .min(1)
    .describe("FDC3 app ids of the agents the rule applies to, e.g. ai-portfolio-assistant"),
  control: z.object({
    id: kebabId.describe("Stable control id; never reuse or change it"),
    title: z.string().min(1),
    objective: z.string().min(1),
    requirements: z
      .array(
        z.object({
          text: z.string().min(1).describe("One testable requirement, e.g. 'X MUST NOT ...'"),
          recommendation: z.string().optional(),
          appliesTo: activityShape
            .optional()
            .describe(
              "The activity this requirement checks, when not the control's sensitive activity " +
                "(e.g. a chat rule on fdc3.chat.message)",
            ),
          mode: z
            .enum(["Automated", "Manual"])
            .default("Automated")
            .describe("Manual when the rule is too vague to automate"),
          parameters: z
            .array(
              z.object({
                id: kebabId,
                label: z.string().min(1),
                description: z.string().min(1),
                values: z.array(z.string()).min(1).describe("Thresholds and lists, as strings"),
              }),
            )
            .default([])
            .describe(
              "Thresholds and lists (order intents, review band); they go in policy, not rule logic",
            ),
        }),
      )
      .min(1),
  }),
  guidance: z
    .array(
      z.object({
        id: z.string().min(1).describe("Short id for the source, e.g. FINOS-AIR"),
        title: z.string().min(1),
        version: z.string().min(1),
        url: z.string().min(1).describe("Link to the guidance or regulation"),
        entries: z
          .array(z.string().min(1))
          .min(1)
          .describe("Clause or entry ids within that source"),
      }),
    )
    .min(1)
    .describe("The guidance or regulation the control comes from"),
};

/** One structured rule, after defaults are applied. */
export type StructuredControl = z.infer<z.ZodObject<typeof structuredControlShape>>;

/** The three Gemara documents produced for one control. */
export type GemaraDocuments = {
  gemaraVersion: string;
  controlCatalog: Record<string, unknown>;
  policy: Record<string, unknown>;
  sensitiveActivities: Record<string, unknown>;
};

/** Build Gemara control catalog, policy and sensitive activity documents for one structured rule. */
export function buildGemara(input: StructuredControl): GemaraDocuments {
  const { control, owner, sensitiveActivity: activity } = input;
  const ids = {
    catalog: `${control.id}-catalog`,
    policy: `${control.id}-policy`,
    activities: `${control.id}-sensitive-activities`,
    activityGroup: "sensitive-activities",
  };
  // One catalog per control, so the catalog author is the control's named owner.
  const author = {
    id: slugify(owner.name),
    name: owner.name,
    type: "Human",
    ...(owner.email ? { contact: { name: owner.name, email: owner.email } } : {}),
  };
  const contact = { name: owner.name, ...(owner.email ? { email: owner.email } : {}) };
  // ar01, ar02, ...: the numbered suffix shared by each requirement and its assessment plan.
  const requirementNumbers = control.requirements.map(
    (_, i) => `ar${String(i + 1).padStart(2, "0")}`,
  );
  const requirementIds = requirementNumbers.map((number) => `${control.id}.${number}`);
  // The control's sensitive activity first, then each other activity a requirement applies to, once each.
  const activities = [
    activity,
    ...control.requirements.flatMap((req) => req.appliesTo ?? []),
  ].filter((a, i, all) => all.findIndex((other) => other.id === a.id) === i);
  const usedKinds = activityKinds.filter((kind) => activities.some((a) => a.kind === kind));
  const guidanceRefs = input.guidance.map(({ id, title, version, url }) => ({
    id,
    title,
    version,
    url,
  }));

  // Each requirement applies to its own activity or the control's, so the router can match on it.
  const controlCatalog = {
    title: control.title,
    metadata: {
      id: ids.catalog,
      type: "ControlCatalog",
      "gemara-version": GEMARA_VERSION,
      description: control.objective,
      author,
      draft: true,
      "mapping-references": guidanceRefs,
      "applicability-groups": activities.map(({ id, title, description }) => ({
        id,
        title,
        description,
      })),
    },
    groups: [
      {
        id: ids.activityGroup,
        title: "Sensitive activities",
        description: "Controls on agent actions.",
      },
    ],
    controls: [
      {
        id: control.id,
        title: control.title,
        objective: control.objective,
        group: ids.activityGroup,
        "assessment-requirements": control.requirements.map((req, i) => ({
          id: requirementIds[i]!,
          text: req.text,
          applicability: [(req.appliesTo ?? activity).id],
          ...(req.recommendation ? { recommendation: req.recommendation } : {}),
        })),
        guidelines: input.guidance.map((g) => ({
          "reference-id": g.id,
          entries: g.entries.map((entry) => ({ "reference-id": entry })),
        })),
      },
    ],
  };

  const policy = {
    title: `${control.title} Policy`,
    metadata: {
      id: ids.policy,
      type: "Policy",
      "gemara-version": GEMARA_VERSION,
      description: `Policy values for ${control.id}.`,
      author,
      draft: true,
      "mapping-references": [
        { id: ids.catalog, title: control.title, version: "draft" },
        { id: ids.activities, title: `${control.title} sensitive activities`, version: "draft" },
        ...guidanceRefs,
      ],
    },
    contacts: { responsible: [contact], accountable: [contact] },
    // The spec keeps agent app ids in policy; Gemara's scope "technologies" lists services,
    // which is where the AI Portfolio Assistant policy names its agent app too.
    scope: { in: { technologies: input.agentAppIds } },
    imports: {
      catalogs: [{ "reference-id": ids.catalog }],
      guidance: input.guidance.map((g) => ({ "reference-id": g.id })),
    },
    adherence: {
      "assessment-plans": control.requirements.map((req, i) => ({
        id: `ap-${control.id}-${requirementNumbers[i]!}`,
        "requirement-id": requirementIds[i]!,
        frequency: "per-activity",
        "evaluation-methods": [{ id: "engine-check", type: "Behavioral", mode: req.mode }],
        ...(req.parameters.length > 0
          ? {
              parameters: req.parameters.map((p) => ({
                id: p.id,
                label: p.label,
                description: p.description,
                "accepted-values": p.values,
              })),
            }
          : {}),
      })),
    },
  };

  // Gemara has no sensitive-activity type; it is modelled as a capability (see docs/adr).
  const sensitiveActivities = {
    title: `${control.title} sensitive activities`,
    metadata: {
      id: ids.activities,
      type: "CapabilityCatalog",
      "gemara-version": GEMARA_VERSION,
      description: "Sensitive activities, modelled as Gemara capabilities.",
      author,
      draft: true,
    },
    groups: usedKinds.map((kind) => ({
      ...activityKindGroups[kind],
      description: "Agent actions that need governing.",
    })),
    capabilities: activities.map(({ id, title, description, kind }) => ({
      id,
      title,
      description,
      group: activityKindGroups[kind].id,
    })),
  };

  return { gemaraVersion: GEMARA_VERSION, controlCatalog, policy, sensitiveActivities };
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "owner"
  );
}
