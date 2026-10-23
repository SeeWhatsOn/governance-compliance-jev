import type { RuleBundle } from "../rule-bundle.ts";

/** A bundle as drafted: the store assigns `version`, and approval fields come from approve. */
export type DraftBundle = Omit<RuleBundle, "version" | "approved_by" | "approved_at">;

/** What ingest or the converter hands the store to create the next draft version. */
export type NewDraft = {
  bundle: DraftBundle;
  /** Email of the control's owner (policy `contacts.accountable[].email`). Only they can approve. */
  controlOwner: string;
  /** False when the draft failed to compile or its tests failed (#7). Such drafts can't be approved. */
  approvable: boolean;
};

/** Names one stored version of one bundle. */
export type BundleVersionRef = { bundleId: string; version: number };

/** Where one version is in its lifecycle. */
export type VersionStatus = "draft" | "live" | "superseded" | "rejected" | "retired";

/** One stored bundle version, with its approval record. */
export type BundleVersion = {
  bundleId: string;
  version: number;
  status: VersionStatus;
  controlOwner: string;
  approvable: boolean;
  createdAt: string;
  /** Body with `version`, plus `approved_by` and `approved_at` once approved. */
  bundle: RuleBundle;
  approval: { approvedBy: string; approvedAt: string } | null;
  rejection: { rejectedBy: string; reason: string; rejectedAt: string } | null;
  retirement: { retiredBy: string; reason: string | null; retiredAt: string } | null;
};

/** One row of the bundle list. */
export type BundleSummary = {
  bundleId: string;
  latestVersion: number;
  liveVersion: number | null;
  retired: boolean;
};

/** Why an approve, reject or retire was refused. */
export type StoreRefusal =
  | "not-found"
  | "not-owner"
  | "already-decided"
  | "not-approvable"
  | "older-than-live"
  | "nothing-live";

/** Result of a lifecycle change: the updated version, or why it was refused. */
export type StoreResult =
  | { ok: true; version: BundleVersion }
  | { ok: false; refusal: StoreRefusal };

/**
 * Append-only, versioned rule bundle store. SQLite today (ADR 0002); kept behind
 * this interface so Postgres can replace it.
 */
export type RuleStore = {
  /** Saves the next version of `bundle.id` as a draft. Never overwrites an existing version. */
  addDraft: (draft: NewDraft) => BundleVersion;
  /** Every bundle with its latest and live version. */
  listBundles: () => BundleSummary[];
  /** One version in full, or null. */
  getVersion: (ref: BundleVersionRef) => BundleVersion | null;
  /** How many bundles have a live version. */
  liveBundleCount: () => number;
  /** The newest rejected version of a bundle that is newer than its live one, or null. Feeds the converter's retry. */
  lastRejection: (bundleId: string) => BundleVersion | null;
  /** Makes a draft live. Only the control owner may approve. */
  approve: (ref: BundleVersionRef, approvedBy: string) => StoreResult;
  /** Records a rejection of a draft. Only the control owner may reject. */
  reject: (ref: BundleVersionRef, rejectedBy: string, reason: string) => StoreResult;
  /** Stops enforcing the live version; history stays. Only its control owner may retire. */
  retire: (bundleId: string, retiredBy: string, reason: string | null) => StoreResult;
};
