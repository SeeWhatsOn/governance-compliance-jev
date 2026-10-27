import { depsFromEnv } from "./src/engine/deps-from-env.ts";
import { readEngineConfig } from "./src/engine/engine-config.ts";
import { startEngine } from "./src/engine/start-engine.ts";

// Entry point: reads config from env and starts the engine HTTP server.
const config = readEngineConfig(process.env);
const { deps, warnings } = depsFromEnv(process.env);
const server = startEngine({ config, deps });

console.log(
  `Engine ${config.engineId} listening on ${server.url.origin}/engines/${config.engineId}`,
);
console.log(`Clef model: ${deps.clef.model}`);
for (const warning of warnings) console.log(warning);
