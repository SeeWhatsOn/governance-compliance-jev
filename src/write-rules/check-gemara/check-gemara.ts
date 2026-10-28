// Node built-ins, not Bun's: this code also ships in the plugin's MCP server, which runs on Node.
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCueErrors, pointAtUserField } from "./read-cue-errors";

/** One problem with a Gemara document, shaped so an LLM can fix it and retry. */
export type SchemaError = { path: string; message: string };

/** A schema error tagged with the index of its document in the list sent, as the MCP tools and upload report it. */
export type ToolError = SchemaError & { document: number };

/** Checks every document and tags each error with its document's index. */
export async function checkGemaraDocuments(docs: readonly unknown[]): Promise<ToolError[]> {
  const perDocument = await Promise.all(
    docs.map(async (doc, document) =>
      (await checkGemaraDocument(doc)).map((error): ToolError => ({ document, ...error })),
    ),
  );
  return perDocument.flat();
}

const here = dirname(fileURLToPath(import.meta.url));

/** Where the vendored Gemara v1.6.0 CUE schemas live (see plugin/schemas/gemara/VERSION). */
export const SCHEMA_DIR =
  // The plugin bundle runs from plugin/server/; the source runs from src/write-rules/check-gemara/.
  [join(here, "../schemas/gemara"), join(here, "../../../plugin/schemas/gemara")].find((dir) =>
    existsSync(dir),
  ) ?? join(here, "../schemas/gemara");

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
    ...(type === "Policy" && isRecord(doc) ? checkUniqueParameterIds(doc) : []),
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

// CUE checks unique ids for catalog entries and mapping references, but not for policy parameters.
// Two with one id would make the converter's lookup by id ambiguous.
function checkUniqueParameterIds(doc: Record<string, unknown>): SchemaError[] {
  const adherence = isRecord(doc.adherence) ? doc.adherence : {};
  const seen = new Set<unknown>();
  return asRecords(adherence["assessment-plans"]).flatMap((plan, i) =>
    asRecords(plan.parameters).flatMap((parameter, j) => {
      if (!seen.has(parameter.id)) {
        seen.add(parameter.id);
        return [];
      }
      const path = `adherence.assessment-plans.${i}.parameters.${j}.id`;
      return [{ path, message: `"${String(parameter.id)}" is already used by another parameter` }];
    }),
  );
}

function asRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

async function runCueVet(doc: unknown, type: GemaraType): Promise<SchemaError[]> {
  const cue = findCue();
  // `json: -` reads JSON from stdin; -c requires every required field to be present.
  const args = ["vet", "-c", "-d", `#${type}`, SCHEMA_DIR, "json:", "-"];
  const result = await run(cue, args, JSON.stringify(doc));
  if (result.exitCode === 0) return [];
  return parseCueErrors(result.stderr).map((error) => pointAtUserField(error, type));
}

// A missing binary also exits non-zero, which would otherwise be parsed as a schema error.
// GUI apps such as Claude Desktop often lack the Homebrew PATH, so CUE_BIN can name the binary.
function findCue(): string {
  const configured = process.env.CUE_BIN;
  if (configured) {
    if (isExecutable(configured)) return configured;
    throw new Error(`CUE_BIN is set to ${configured}, but no cue CLI is there`);
  }
  const onPath = (process.env.PATH ?? "")
    .split(delimiter)
    .map((dir) => join(dir, process.platform === "win32" ? "cue.exe" : "cue"))
    .find(isExecutable);
  if (onPath) return onPath;
  throw new Error(
    "cue CLI not found on PATH; install it with `brew install cue`, or set CUE_BIN to its path",
  );
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function run(
  command: string,
  args: string[],
  stdin: string,
): Promise<{ exitCode: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, (error, _stdout, stderr) => {
      if (error && typeof error.code !== "number") reject(error);
      else resolve({ exitCode: typeof error?.code === "number" ? error.code : 0, stderr });
    });
    child.stdin?.end(stdin);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
