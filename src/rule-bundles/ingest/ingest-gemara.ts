import type { EngineDeps } from "../../engine/engine-deps.ts";
import {
  checkGemaraDocument,
  type ToolError,
  type ToolErrorDocument,
} from "../../write-rules/check-gemara/check-gemara.ts";
import { isJsonObject } from "../json-object.ts";
import type { BundleVersion } from "../store/rule-store.ts";
import type {
  Conversion,
  DraftChecks,
  GemaraSubmission,
  RequirementSummary,
} from "./gemara-converter.ts";

/** A stored draft version plus what the converter's compile and test run found. */
export type DraftReport = BundleVersion & { checks: DraftChecks };

/** What ingest returns: the draft versions it stored (with tests and checks), what happened to each requirement, or why it refused. */
export type IngestResult =
  | { ok: true; sourceId: number; drafts: DraftReport[]; requirements: RequirementSummary[] }
  | { ok: false; reason: "invalid"; errors: ToolError[] }
  | { ok: false; reason: "converter-failed"; message: string };

const documentKeys: ToolErrorDocument[] = ["controlCatalog", "policy", "sensitiveActivities"];

/** The three documents, or one error per missing one. Other keys (e.g. `gemaraVersion`) are ignored. */
function readSubmission(body: unknown): { submission: GemaraSubmission } | { errors: ToolError[] } {
  const given = isJsonObject(body) ? body : {};
  const errors = documentKeys
    .filter((key) => !isJsonObject(given[key]))
    .map((document): ToolError => ({
      document,
      path: "",
      message: "Missing: send this Gemara document as a JSON object",
    }));
  if (errors.length > 0) return { errors };
  const { controlCatalog, policy, sensitiveActivities } = given;
  if (!isJsonObject(controlCatalog) || !isJsonObject(policy) || !isJsonObject(sensitiveActivities))
    return { errors };
  return { submission: { controlCatalog, policy, sensitiveActivities } };
}

async function schemaErrors(submission: GemaraSubmission): Promise<ToolError[]> {
  const perDocument = await Promise.all(
    documentKeys.map(async (document) =>
      (await checkGemaraDocument(submission[document])).map((error): ToolError => ({
        document,
        ...error,
      })),
    ),
  );
  return perDocument.flat();
}

/** The control owner: the first `contacts.accountable[].email` in the policy. */
function ownerEmail(policy: Record<string, unknown>): string | null {
  const contacts = policy.contacts;
  const accountable =
    isJsonObject(contacts) && Array.isArray(contacts.accountable) ? contacts.accountable : [];
  for (const person of accountable) {
    if (isJsonObject(person) && typeof person.email === "string" && person.email.trim() !== "")
      return person.email.trim();
  }
  return null;
}

/**
 * Validates Gemara against the v1.6.0 schemas, converts it and stores each draft with its source.
 * Shared by the REST route and the MCP tool. Throws only when `cue` itself can't run.
 */
export async function ingestGemara(deps: EngineDeps, body: unknown): Promise<IngestResult> {
  const read = readSubmission(body);
  if ("errors" in read) return { ok: false, reason: "invalid", errors: read.errors };
  const { submission } = read;

  const errors = await schemaErrors(submission);
  const owner = ownerEmail(submission.policy);
  // Approval needs someone to approve; the schema allows a contact without an email.
  if (!owner) {
    errors.push({
      document: "policy",
      path: "contacts.accountable",
      message: "Name an accountable person with an email",
    });
  }
  if (errors.length > 0 || !owner) return { ok: false, reason: "invalid", errors };

  let converted: Conversion;
  try {
    converted = await deps.convertGemara(submission);
  } catch (error) {
    return {
      ok: false,
      reason: "converter-failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }

  // One transaction: the drafts and their source land together or not at all.
  return deps.db.transaction(() => {
    const drafts = converted.drafts.map(({ bundle, approvable, checks }): DraftReport => ({
      ...deps.ruleStore.addDraft({ bundle, controlOwner: owner, approvable }),
      checks,
    }));
    const source = deps.gemaraSources.save(
      submission,
      drafts.map((d) => ({ bundleId: d.bundleId, version: d.version })),
    );
    return {
      ok: true as const,
      sourceId: source.sourceId,
      drafts,
      requirements: converted.requirements,
    };
  })();
}
