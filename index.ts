import { depsFromEnv } from "./src/engine/deps-from-env.ts";
import { openAccessWarning, readEngineConfig } from "./src/engine/engine-config.ts";
import { startEngine } from "./src/engine/start-engine.ts";

// Entry point: reads config from env and starts the engine HTTP server.
const config = readEngineConfig(process.env);
const { deps, warnings } = depsFromEnv(process.env);
const server = startEngine({ config, deps });

console.log(`Engine listening on ${server.url.origin} (POST /decide)`);
console.log(`Clef model: ${deps.clef.model}`);
const openWarning = openAccessWarning(config);
for (const warning of openWarning ? [openWarning, ...warnings] : warnings) console.log(warning);
