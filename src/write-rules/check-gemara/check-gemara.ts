import { $ } from "bun";
import { parseCueErrors, pointAtUserField } from "./read-cue-errors";

/** One problem with a Gemara document, shaped so an LLM can fix it and retry. */
export type SchemaError = { path: string; message: string };

/** Which of the three Gemara documents (control catalog, policy, sensitive activities) an error is in. */
export type ToolErrorDocument = "controlCatalog" | "policy" | "sensitiveActivities";

/** A schema error tagged with its document, as the MCP tools and ingest report it. */
export type ToolError = SchemaError & { document: ToolErrorDocument };

// Vendored Gemara v1.6.0 CUE schemas (see schemas/gemara/VERSION).
const SCHEMA_DIR = `${import.meta.dir}/../../../schemas/gemara`;

/** The Gemara schema version every document must declare in `metadata.gemara-version`. */
export const GEMARA_VERSION = "1.6.0";

/** Every `metadata.type` Gemara v1.6.0 defines; each maps to the CUE definition `#<type>`. */
export const GEMARA_TYPES = [
  "CapabilityCatalog",
  "ControlCatalog",
  "GuidanceCatalog",
  "ThreatCatalog",
  "RiskCatalog",
  "Policy",
  "MappingDocument",
  "Lexicon",
  "EvaluationLog",
  "EnforcementLog",
  "VectorCatalog",
  "PrincipleCatalog",
  "AuditLog",
] as const;

/** One Gemara document type, as declared in `metadata.type`. */
export type GemaraType = (typeof GEMARA_TYPES)[number];

/** Check a Gemara JSON document against the pinned Gemara CUE schema for its declared type. */
export async function checkGemaraDocument(doc: unknown): Promise<SchemaError[]> {
  const metadata = isRecord(doc) && isRecord(doc.metadata) ? doc.metadata : {};
  const type = metadata.type;
  if (!isGemaraType(type)) {
    const message = `${JSON.stringify(type) ?? "missing"} is not a Gemara type; use one of ${GEMARA_TYPES.join(", ")}`;
    return [{ path: "metadata.type", message }];
  }
  return [
    ...checkVersion(metadata),
    ...(type === "ControlCatalog" && isRecord(doc) ? checkControlReferences(doc, metadata) : []),
    ...(await runCueVet(doc, type)),
  ];
}

function isGemaraType(value: unknown): value is GemaraType {
  return GEMARA_TYPES.some((type) => type === value);
}

// CUE accepts any string as gemara-version, so the pin is enforced here.
function checkVersion(metadata: Record<string, unknown>): SchemaError[] {
  const version = metadata["gemara-version"];
  if (version === undefined || version === GEMARA_VERSION) return [];
  return [
    {
      path: "metadata.gemara-version",
      message: `must be "${GEMARA_VERSION}", got ${JSON.stringify(version)}`,
    },
  ];
}

// CUE does not check that a control's guidelines and threats point at a declared
// mapping reference, so a control could claim a source that leads nowhere.
function checkControlReferences(
  doc: Record<string, unknown>,
  metadata: Record<string, unknown>,
): SchemaError[] {
  const declared = new Set(asRecords(metadata["mapping-references"]).map((ref) => ref.id));
  return asRecords(doc.controls).flatMap((control, i) =>
    (["guidelines", "threats"] as const).flatMap((field) =>
      asRecords(control[field]).flatMap((mapping, j) => {
        const id = mapping["reference-id"];
        if (typeof id !== "string" || declared.has(id)) return [];
        const path = `controls.${i}.${field}.${j}.reference-id`;
        return [{ path, message: `"${id}" is not declared in metadata.mapping-references` }];
      }),
    ),
  );
}

function asRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

async function runCueVet(doc: unknown, type: GemaraType): Promise<SchemaError[]> {
  // A missing binary also exits 1, which would otherwise be parsed as a schema error.
  if (!Bun.which("cue", { PATH: process.env.PATH ?? "" })) {
    throw new Error("cue CLI not found on PATH; install it with `brew install cue`");
  }
  const input = new Response(JSON.stringify(doc));
  // `json: -` reads JSON from stdin; -c requires every required field to be present.
  const result = await $`cue vet -c -d ${"#" + type} ${SCHEMA_DIR} json: - < ${input}`
    .nothrow()
    .quiet();
  if (result.exitCode === 0) return [];
  return parseCueErrors(result.stderr.toString()).map((error) => pointAtUserField(error, type));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
