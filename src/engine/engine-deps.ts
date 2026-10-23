import type { Database } from "bun:sqlite";
import type { GemaraConverter } from "../rule-bundles/ingest/gemara-converter.ts";
import type { GemaraSourceStore } from "../rule-bundles/ingest/gemara-source-store.ts";
import type { RuleStore } from "../rule-bundles/store/rule-store.ts";

/**
 * Everything the engine talks to outside its own code. Tests swap these for
 * in-memory SQLite and fakes. Later tickets add Clef here.
 */
export type EngineDeps = {
  db: Database;
  ruleStore: RuleStore;
  gemaraSources: GemaraSourceStore;
  /** Drafts bundles from validated Gemara (#7 plugs the LLM converter in here). */
  convertGemara: GemaraConverter;
};
