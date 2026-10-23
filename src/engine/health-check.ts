import { readEngineConfig, type EngineEnv } from "./engine-config.ts";

// The container's health check. Every engine path needs an API key, so it runs inside the container,
// where the keys already are, and calls GET /engines/{engineId} with the first one.

/** Calls the local engine's info endpoint the way the env configures it; healthy only on 200. */
export async function checkHealth(env: EngineEnv): Promise<{ healthy: boolean; status: number }> {
  const config = readEngineConfig(env);
  const res = await fetch(`http://localhost:${config.port}/engines/${config.engineId}`, {
    headers: { authorization: `Bearer ${config.apiKeys[0]!.key}` },
    signal: AbortSignal.timeout(5000),
  });
  return { healthy: res.status === 200, status: res.status };
}

if (import.meta.main) {
  const result = await checkHealth(process.env).catch(() => ({ healthy: false, status: 0 }));
  process.exit(result.healthy ? 0 : 1);
}
