import { Database } from "bun:sqlite";
import { depsFromEnv } from "./src/engine/deps-from-env.ts";
import { readEngineConfig } from "./src/engine/engine-config.ts";
import { startEngine } from "./src/engine/start-engine.ts";

// Entry point: reads config from env and starts the engine HTTP server.
const config = readEngineConfig(process.env);
const db = new Database(process.env.ENGINE_DB_PATH ?? "compliance-engine.sqlite");
// Litestream replicates from the WAL; the busy timeout covers its brief checkpoint locks.
db.run("PRAGMA journal_mode = WAL");
db.run("PRAGMA busy_timeout = 5000");
const { deps, warnings } = depsFromEnv(process.env, db);
const server = startEngine({ config, deps });

console.log(
  `Engine ${config.engineId} listening on ${server.url.origin}/engines/${config.engineId}`,
);
console.log(`Clef model: ${deps.clef.model}`);
for (const warning of warnings) console.log(warning);
