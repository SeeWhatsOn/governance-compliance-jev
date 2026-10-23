import type { Database } from "bun:sqlite";
import type { BundleVersionRef } from "../store/rule-store.ts";
import type { GemaraSubmission } from "./gemara-converter.ts";

/** The Gemara a draft was converted from. */
export type GemaraSource = {
  sourceId: number;
  receivedAt: string;
  documents: GemaraSubmission;
};

/** Append-only record of submitted Gemara and which draft versions came from it. */
export type GemaraSourceStore = {
  /** Saves one submission and links it to the drafts made from it. */
  save: (documents: GemaraSubmission, drafts: BundleVersionRef[]) => GemaraSource;
  /** The Gemara one draft version was made from, or null. */
  sourceOf: (ref: BundleVersionRef) => GemaraSource | null;
};

// Kept beside the rule store's tables rather than inside them: one submission can
// make several drafts, and the store stays about bundles only.
const schema = `
CREATE TABLE IF NOT EXISTS gemara_sources (
  source_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  documents   TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gemara_source_drafts (
  bundle_id TEXT    NOT NULL,
  version   INTEGER NOT NULL,
  source_id INTEGER NOT NULL REFERENCES gemara_sources (source_id),
  PRIMARY KEY (bundle_id, version)
);
CREATE TRIGGER IF NOT EXISTS gemara_sources_no_update BEFORE UPDATE ON gemara_sources
  BEGIN SELECT RAISE(ABORT, 'gemara_sources is append-only'); END;
CREATE TRIGGER IF NOT EXISTS gemara_sources_no_delete BEFORE DELETE ON gemara_sources
  BEGIN SELECT RAISE(ABORT, 'gemara_sources is append-only'); END;
`;

type SourceRow = { source_id: number; documents: string; received_at: string };

/** A Gemara source store on a bun:sqlite database. Creates its tables if missing. */
export function createGemaraSourceStore(
  db: Database,
  now: () => Date = () => new Date(),
): GemaraSourceStore {
  db.exec(schema);

  const insertSource = db.query<{ source_id: number }, [string, string]>(
    "INSERT INTO gemara_sources (documents, received_at) VALUES (?, ?) RETURNING source_id",
  );
  const insertLink = db.query(
    "INSERT INTO gemara_source_drafts (bundle_id, version, source_id) VALUES (?, ?, ?)",
  );
  const sourceFor = db.query<SourceRow, [string, number]>(
    `SELECT s.source_id, s.documents, s.received_at FROM gemara_sources s
     JOIN gemara_source_drafts d ON d.source_id = s.source_id WHERE d.bundle_id = ? AND d.version = ?`,
  );

  const save = db.transaction((documents: GemaraSubmission, drafts: BundleVersionRef[]) => {
    const receivedAt = now().toISOString();
    const row = insertSource.get(JSON.stringify(documents), receivedAt);
    if (!row) throw new Error("Gemara source was not saved");
    for (const draft of drafts) insertLink.run(draft.bundleId, draft.version, row.source_id);
    return { sourceId: row.source_id, receivedAt, documents };
  });

  function sourceOf({ bundleId, version }: BundleVersionRef): GemaraSource | null {
    const row = sourceFor.get(bundleId, version);
    // Written by save from a checked submission, so the parse is trusted.
    return row
      ? {
          sourceId: row.source_id,
          receivedAt: row.received_at,
          documents: JSON.parse(row.documents),
        }
      : null;
  }

  return { save, sourceOf };
}
