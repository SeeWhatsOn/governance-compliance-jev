import type { DraftParameter } from "../../rule-bundles/converter/llm-drafter.ts";
import {
  readGemaraControls,
  type GemaraReading,
} from "../../rule-bundles/converter/read-gemara-controls.ts";
import type { GemaraSourceStore } from "../../rule-bundles/ingest/gemara-source-store.ts";
import { isJsonObject, type JsonObject } from "../../rule-bundles/json-object.ts";
import type { BundleVersion, RuleStore } from "../../rule-bundles/store/rule-store.ts";
import {
  activityKindGroups,
  activityKinds,
  type ActivityKind,
} from "../../write-rules/mcp-tool/build-gemara.ts";

/** A Gemara document a decision log points back to (its `metadata.id`, title and version). */
export type GemaraDocumentRef = { id: string; title: string; version: string };

/** What a live bundle's own Gemara says about one of its requirements. */
export type LiveRequirement = {
  /** FDC3 intents or context types the requirement applies to. */
  applicability: string[];
  planId?: string;
  /** How sure Clef must be (0 to 1) to route an unknown activity here: the plan's `routing-confidence-above`. */
  routingThreshold?: number;
};

/** Who approved a bundle version and when; both null only for a bundle stored without approval. */
export type Approval = { approvedBy: string | null; approvedAt: string | null };

/** One live bundle version plus what its approved Gemara source says, read once per decision. */
export type LiveRule = {
  /** The bundle version as the rule store holds it. */
  stored: BundleVersion;
  /** The Gemara control the bundle enforces. */
  controlId: string;
  approval: Approval;
  /** Keyed by requirement id; only the bundle's own requirements. */
  requirements: Record<string, LiveRequirement>;
  /** App IDs this bundle's policy lists as agents (`scope.in.technologies`). */
  agentAppIds: string[];
  /** What each activity id the bundle's Gemara describes means; Clef reads these to route unknowns. */
  activities: Record<string, string>;
  /** Whether each activity id is an intent or a context type, where the Gemara records it. */
  activityKinds: Record<string, ActivityKind>;
  catalog: GemaraDocumentRef;
  policy: GemaraDocumentRef;
};

/** The policy parameter that sets how sure Clef must be before an unknown activity is routed to a requirement. */
export const routingThresholdParameter = "routing-confidence-above";

// Drafts, rejected, superseded and retired versions are never returned, so they never route or decide anything.

/** Every live bundle version with the Gemara it was approved from. */
export function loadLiveRules(ruleStore: RuleStore, gemaraSources: GemaraSourceStore): LiveRule[] {
  const rules: LiveRule[] = [];
  for (const summary of ruleStore.listBundles()) {
    if (summary.liveVersion === null) continue;
    const ref = { bundleId: summary.bundleId, version: summary.liveVersion };
    const version = ruleStore.getVersion(ref);
    if (!version) continue;
    rules.push(withGemara(version, gemaraSources));
  }
  return rules;
}

function withGemara(stored: BundleVersion, gemaraSources: GemaraSourceStore): LiveRule {
  const controlId = stored.bundle.control["entry-id"];
  const approval = {
    approvedBy: stored.approval?.approvedBy ?? null,
    approvedAt: stored.approval?.approvedAt ?? null,
  };
  const source = gemaraSources.sourceOf({ bundleId: stored.bundleId, version: stored.version });
  // A bundle stored without Gemara (only possible outside ingest) matches nothing and lists no agents.
  if (!source) {
    const missing = {
      id: stored.bundle.control["reference-id"],
      title: controlId,
      version: "unknown",
    };
    return {
      stored,
      controlId,
      approval,
      requirements: {},
      agentAppIds: [],
      activities: {},
      activityKinds: {},
      catalog: missing,
      policy: { ...missing, id: `${controlId}-policy` },
    };
  }
  const reading = readGemaraControls(source.documents);
  const control = reading.controls.find((c) => c.id === controlId);
  const requirements: Record<string, LiveRequirement> = {};
  for (const req of control?.requirements ?? []) {
    if (!(req.id in stored.bundle.requirements)) continue;
    const routingThreshold = thresholdOf(req.parameters);
    requirements[req.id] = {
      applicability: req.applicability,
      ...(req.planId ? { planId: req.planId } : {}),
      ...(routingThreshold === undefined ? {} : { routingThreshold }),
    };
  }
  return {
    stored,
    controlId,
    approval,
    requirements,
    agentAppIds: reading.agentAppIds,
    activities: activityDescriptions(source.documents.controlCatalog, reading.sensitiveActivities),
    activityKinds: kindsOf(source.documents.sensitiveActivities),
    catalog: documentRef(source.documents.controlCatalog),
    policy: documentRef(source.documents.policy),
  };
}

// One number from 0 to 1. Anything else means the policy sets no threshold, so Clef cannot route here.
function thresholdOf(parameters: readonly DraftParameter[]): number | undefined {
  const values = parameters.find((p) => p.id === routingThresholdParameter)?.values ?? [];
  const value = values.length === 1 ? Number(values[0]) : Number.NaN;
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

// Both the sensitive activities (capabilities) and the catalog's applicability groups describe activity ids.
function activityDescriptions(
  catalog: JsonObject,
  capabilities: GemaraReading["sensitiveActivities"],
): Record<string, string> {
  const metadata = isJsonObject(catalog.metadata) ? catalog.metadata : {};
  const groups = Array.isArray(metadata["applicability-groups"])
    ? metadata["applicability-groups"].filter(isJsonObject)
    : [];
  const described: Record<string, string> = {};
  const describe = (id: unknown, title: unknown, description: unknown) => {
    if (typeof id !== "string" || !id.trim()) return;
    const parts = [title, description].filter(
      (t): t is string => typeof t === "string" && t.trim() !== "",
    );
    described[id.trim()] = parts.length > 0 ? parts.join(": ") : id.trim();
  };
  for (const group of groups) describe(group.id, group.title, group.description);
  for (const capability of capabilities)
    describe(capability.id, capability.title, capability.description);
  return described;
}

// The scaffolder files each sensitive activity under a group naming its kind; Gemara written by hand may not.
function kindsOf(sensitiveActivities: JsonObject): Record<string, ActivityKind> {
  const capabilities = Array.isArray(sensitiveActivities.capabilities)
    ? sensitiveActivities.capabilities.filter(isJsonObject)
    : [];
  const kinds: Record<string, ActivityKind> = {};
  for (const { id, group } of capabilities) {
    const kind = activityKinds.find((k) => activityKindGroups[k].id === group);
    if (typeof id === "string" && id.trim() && kind) kinds[id.trim()] = kind;
  }
  return kinds;
}

function documentRef(document: JsonObject): GemaraDocumentRef {
  const metadata = isJsonObject(document.metadata) ? document.metadata : {};
  const text = (value: unknown, fallback: string) =>
    typeof value === "string" && value.trim() ? value.trim() : fallback;
  const id = text(metadata.id, "unknown");
  // Scaffolded Gemara has no version yet; "draft" matches the scaffolder's own mapping references.
  return { id, title: text(document.title, id), version: text(metadata.version, "draft") };
}
