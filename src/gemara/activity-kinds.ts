// How our Gemara records whether an activity id is an FDC3 intent or a context type. Gemara has no field
// for this, so the sensitive-activity catalog files each capability under one of these groups (ADR 0001).
// The scaffolder writes the groups and the engine reads them back, so both sides share this one module.

/** Whether an activity id is an FDC3 intent name or an FDC3 context type. */
export const activityKinds = ["intent", "contextType"] as const;

/** Which kind of FDC3 activity an id names. */
export type ActivityKind = (typeof activityKinds)[number];

/** The capability group that records each activity kind. */
export const activityKindGroups: Record<ActivityKind, { id: string; title: string }> = {
  intent: { id: "fdc3-intents", title: "FDC3 intents" },
  contextType: { id: "fdc3-context-types", title: "FDC3 context types" },
};

/** The activity kind a capability's group records, or undefined for any other group. */
export function activityKindOfGroup(group: unknown): ActivityKind | undefined {
  return activityKinds.find((kind) => activityKindGroups[kind].id === group);
}
