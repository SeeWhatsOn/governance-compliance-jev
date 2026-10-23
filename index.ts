import { Database } from "bun:sqlite";
import { createSqliteDecisionLogStore } from "./src/decisions/evidence/decision-log-store.ts";
import { readEngineConfig } from "./src/engine/engine-config.ts";
import { startEngine } from "./src/engine/start-engine.ts";
import { clefFromEnv } from "./src/decisions/clef/clef-from-env.ts";
import { createClaudeDrafter } from "./src/rule-bundles/converter/claude-llm-drafter.ts";
import { createGemaraConverter } from "./src/rule-bundles/converter/convert-gemara.ts";
import { converterNeedsApiKey } from "./src/rule-bundles/ingest/gemara-converter.ts";
import { createGemaraSourceStore } from "./src/rule-bundles/ingest/gemara-source-store.ts";
import { createSqliteRuleStore } from "./src/rule-bundles/store/sqlite-rule-store.ts";

// Entry point: reads config from env and starts the engine HTTP server.
const config = readEngineConfig(process.env);
// The Workers AI Clef when Cloudflare credentials are set; otherwise Clef-backed rules give Review.
const { clef, warning: clefWarning } = clefFromEnv(process.env);
const db = new Database(process.env.ENGINE_DB_PATH ?? "compliance-engine.sqlite");
const ruleStore = createSqliteRuleStore(db);
// Without an Anthropic key there is no LLM, so ingest validates and answers 503.
const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
const convertGemara = apiKey
  ? createGemaraConverter({
      drafter: createClaudeDrafter({
        apiKey,
        model: process.env.CONVERTER_MODEL?.trim() || undefined,
      }),
      ruleStore,
    })
  : converterNeedsApiKey;
const server = startEngine({
  config,
  deps: {
    db,
    ruleStore,
    gemaraSources: createGemaraSourceStore(db),
    convertGemara,
    decisionLog: createSqliteDecisionLogStore(db),
    clef,
  },
});

console.log(
  `Engine ${config.engineId} listening on ${server.url.origin}/engines/${config.engineId}`,
);
console.log(`Clef model: ${clef.model}`);
if (clefWarning) console.log(clefWarning);
if (!apiKey) console.log("ANTHROPIC_API_KEY is not set: POST /gemara will answer 503");
