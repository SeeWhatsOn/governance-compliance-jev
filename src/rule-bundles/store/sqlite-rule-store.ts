import type { Database } from "bun:sqlite";
import { checkBundle } from "../../decisions/cel/check-bundle.ts";
import type {
  BundleSummary,
  BundleVersion,
  BundleVersionRef,
  DraftBundle,
  NewDraft,
  RuleStore,
  StoreRefusal,
  StoreResult,
} from "./rule-store.ts";

// Two insert-only tables. A version row is never changed; approve, reject and retire
// are events, and a version's status is worked out from them (see ADR 0002).
const schema = `
CREATE TABLE IF NOT EXISTS rule_bundle_versions (
  bundle_id     TEXT    NOT NULL,
  version       INTEGER NOT NULL,
  body          TEXT    NOT NULL,
  control_owner TEXT    NOT NULL,
  approvable    INTEGER NOT NULL,
  created_at    TEXT    NOT NULL,
  PRIMARY KEY (bundle_id, version)
);
CREATE TABLE IF NOT EXISTS rule_bundle_events (
  seq       INTEGER PRIMARY KEY AUTOINCREMENT,
  bundle_id TEXT    NOT NULL,
  version   INTEGER NOT NULL,
  kind      TEXT    NOT NULL CHECK (kind IN ('approved', 'rejected', 'retired')),
  actor     TEXT    NOT NULL,
  reason    TEXT,
  at        TEXT    NOT NULL,
  FOREIGN KEY (bundle_id, version) REFERENCES rule_bundle_versions (bundle_id, version)
);
CREATE TRIGGER IF NOT EXISTS rule_bundle_versions_no_update BEFORE UPDATE ON rule_bundle_versions
  BEGIN SELECT RAISE(ABORT, 'rule_bundle_versions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS rule_bundle_versions_no_delete BEFORE DELETE ON rule_bundle_versions
  BEGIN SELECT RAISE(ABORT, 'rule_bundle_versions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS rule_bundle_events_no_update BEFORE UPDATE ON rule_bundle_events
  BEGIN SELECT RAISE(ABORT, 'rule_bundle_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS rule_bundle_events_no_delete BEFORE DELETE ON rule_bundle_events
  BEGIN SELECT RAISE(ABORT, 'rule_bundle_events is append-only'); END;
`;

type VersionRow = {
  bundle_id: string;
  version: number;
  body: string;
  control_owner: string;
  approvable: number;
  created_at: string;
};

type EventRow = {
  seq: number;
  version: number;
  kind: "approved" | "rejected" | "retired";
  actor: string;
  reason: string | null;
  at: string;
};

// Where a bundle stands, worked out from its events. The one place live and retired are decided.
type Lifecycle = {
  lastApproved: EventRow | undefined;
  liveVersion: number | null;
  retired: boolean;
};

function lifecycleOf(events: EventRow[]): Lifecycle {
  const lastApproved = events.findLast((e) => e.kind === "approved");
  // Retire is recorded against the live version, so only a retire after the last approval counts.
  const retired =
    lastApproved !== undefined &&
    events.some((e) => e.kind === "retired" && e.seq > lastApproved.seq);
  return {
    lastApproved,
    liveVersion: lastApproved && !retired ? lastApproved.version : null,
    retired,
  };
}

function statusOf(version: number, events: EventRow[]): BundleVersion["status"] {
  const own = events.filter((e) => e.version === version);
  if (own.some((e) => e.kind === "rejected")) return "rejected";
  if (!own.some((e) => e.kind === "approved")) return "draft";
  const { lastApproved, retired } = lifecycleOf(events);
  if (lastApproved?.version !== version) return "superseded";
  return retired ? "retired" : "live";
}

function toVersion(row: VersionRow, events: EventRow[]): BundleVersion {
  // Written by addDraft from a checked DraftBundle, so the parse is trusted.
  const body: DraftBundle = JSON.parse(row.body);
  const own = events.filter((e) => e.version === row.version);
  const approved = own.find((e) => e.kind === "approved");
  const rejected = own.find((e) => e.kind === "rejected");
  const retired = own.find((e) => e.kind === "retired");

  return {
    bundleId: row.bundle_id,
    version: row.version,
    status: statusOf(row.version, events),
    controlOwner: row.control_owner,
    approvable: row.approvable === 1,
    createdAt: row.created_at,
    bundle: {
      ...body,
      version: row.version,
      ...(approved ? { approved_by: approved.actor, approved_at: approved.at } : {}),
    },
    approval: approved ? { approvedBy: approved.actor, approvedAt: approved.at } : null,
    rejection: rejected
      ? { rejectedBy: rejected.actor, reason: rejected.reason ?? "", rejectedAt: rejected.at }
      : null,
    retirement: retired
      ? { retiredBy: retired.actor, reason: retired.reason, retiredAt: retired.at }
      : null,
  };
}

// Owners are emails, so compare without case or stray spaces.
function isOwner(version: BundleVersion, person: string): boolean {
  return version.controlOwner.trim().toLowerCase() === person.trim().toLowerCase();
}

function filled(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

// Callers pass parsed JSON, so check at runtime the fields the store relies on.
function checkDraft({ bundle, controlOwner }: NewDraft): void {
  if (!filled(bundle.id)) throw new Error("Draft needs a non-empty bundle id");
  if (!filled(bundle.control?.["reference-id"]) || !filled(bundle.control?.["entry-id"])) {
    throw new Error("Draft needs a control with reference-id and entry-id");
  }
  if (!filled(controlOwner)) throw new Error("Draft needs the control owner's email");
}

/** A rule store on a bun:sqlite database. Creates its tables if missing. `now` is for tests. */
export function createSqliteRuleStore(db: Database, now: () => Date = () => new Date()): RuleStore {
  db.exec(schema);

  const versionRow = db.query<VersionRow, [string, number]>(
    "SELECT * FROM rule_bundle_versions WHERE bundle_id = ? AND version = ?",
  );
  const eventsFor = db.query<EventRow, [string]>(
    "SELECT seq, version, kind, actor, reason, at FROM rule_bundle_events WHERE bundle_id = ? ORDER BY seq",
  );
  const latestVersion = db.query<{ version: number | null }, [string]>(
    "SELECT MAX(version) AS version FROM rule_bundle_versions WHERE bundle_id = ?",
  );
  const bundleIds = db.query<{ bundle_id: string }, []>(
    "SELECT DISTINCT bundle_id FROM rule_bundle_versions ORDER BY bundle_id",
  );
  const insertVersion = db.query(
    `INSERT INTO rule_bundle_versions (bundle_id, version, body, control_owner, approvable, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const insertEvent = db.query(
    "INSERT INTO rule_bundle_events (bundle_id, version, kind, actor, reason, at) VALUES (?, ?, ?, ?, ?, ?)",
  );

  function getVersion({ bundleId, version }: BundleVersionRef): BundleVersion | null {
    const row = versionRow.get(bundleId, version);
    return row ? toVersion(row, eventsFor.all(bundleId)) : null;
  }

  function summary(bundleId: string): BundleSummary {
    const { liveVersion, retired } = lifecycleOf(eventsFor.all(bundleId));
    return {
      bundleId,
      latestVersion: latestVersion.get(bundleId)?.version ?? 0,
      liveVersion,
      retired,
    };
  }

  // Read and insert in one transaction so two drafts can't claim the same version.
  const addDraft = db.transaction((draft: NewDraft): BundleVersion => {
    checkDraft(draft);
    const bundleId = draft.bundle.id;
    const version = (latestVersion.get(bundleId)?.version ?? 0) + 1;
    // Drop any version or approval a caller sent; the store owns those.
    const sent: Record<string, unknown> = { ...draft.bundle };
    const { version: _v, approved_by: _by, approved_at: _at, ...body } = sent;
    insertVersion.run(
      bundleId,
      version,
      JSON.stringify(body),
      draft.controlOwner,
      draft.approvable ? 1 : 0,
      now().toISOString(),
    );
    const stored = getVersion({ bundleId, version });
    if (!stored) throw new Error(`Draft ${bundleId} v${version} was not saved`);
    return stored;
  });

  function listBundles(): BundleSummary[] {
    return bundleIds.all().map((row) => summary(row.bundle_id));
  }

  function lastRejection(bundleId: string): BundleVersion | null {
    const { latestVersion: latest, liveVersion } = summary(bundleId);
    for (let version = latest; version > (liveVersion ?? 0); version--) {
      const found = getVersion({ bundleId, version });
      if (found?.rejection) return found;
    }
    return null;
  }

  function addEvent(
    ref: BundleVersionRef,
    kind: EventRow["kind"],
    actor: string,
    reason: string | null,
  ): void {
    insertEvent.run(ref.bundleId, ref.version, kind, actor, reason, now().toISOString());
  }

  // Approve and reject share these checks: the version exists, `person` owns it, and it is still a draft.
  function undecidedDraftOwnedBy(
    ref: BundleVersionRef,
    person: string,
  ): BundleVersion | StoreRefusal {
    const found = getVersion(ref);
    if (!found) return "not-found";
    if (!isOwner(found, person)) return "not-owner";
    if (found.status !== "draft") return "already-decided";
    return found;
  }

  // Each check and its event write share one transaction, so two approvals can't race.
  const approve = db.transaction((ref: BundleVersionRef, approvedBy: string): StoreResult => {
    const found = undecidedDraftOwnedBy(ref, approvedBy);
    if (typeof found === "string") return { ok: false, refusal: found };
    // Re-check the stored bundle rather than trust the flag alone: what goes live must compile and pass.
    if (!found.approvable || checkBundle(found.bundle).failures.length > 0) {
      return { ok: false, refusal: "not-approvable" };
    }
    // Approving an old draft after a newer one went live would silently roll back.
    const live = summary(ref.bundleId).liveVersion;
    if (live !== null && live > ref.version) return { ok: false, refusal: "older-than-live" };
    addEvent(ref, "approved", approvedBy, null);
    return rereadAsResult(ref);
  });

  const reject = db.transaction(
    (ref: BundleVersionRef, rejectedBy: string, reason: string): StoreResult => {
      const found = undecidedDraftOwnedBy(ref, rejectedBy);
      if (typeof found === "string") return { ok: false, refusal: found };
      addEvent(ref, "rejected", rejectedBy, reason);
      return rereadAsResult(ref);
    },
  );

  // Retiring records an event against the live version, so a later approval can make the bundle live again.
  const retire = db.transaction(
    (bundleId: string, retiredBy: string, reason: string | null): StoreResult => {
      const { latestVersion: latest, liveVersion: live } = summary(bundleId);
      if (latest === 0) return { ok: false, refusal: "not-found" };
      const found = live === null ? null : getVersion({ bundleId, version: live });
      if (!found) return { ok: false, refusal: "nothing-live" };
      if (!isOwner(found, retiredBy)) return { ok: false, refusal: "not-owner" };
      addEvent(found, "retired", retiredBy, reason);
      return rereadAsResult(found);
    },
  );

  // Reads the version back after an event, so the result shows its new status.
  function rereadAsResult(ref: BundleVersionRef): StoreResult {
    const updated = getVersion(ref);
    if (!updated) throw new Error(`${ref.bundleId} v${ref.version} vanished`);
    return { ok: true, version: updated };
  }

  return {
    addDraft,
    listBundles,
    getVersion,
    liveBundleCount: () => listBundles().filter((s) => s.liveVersion !== null).length,
    lastRejection,
    approve,
    reject,
    retire,
  };
}
