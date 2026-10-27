import type { BunRequest, Server } from "bun";
import { sailExtensionRoutes } from "../sail-extension/extension-routes.ts";
import { callerFor } from "./api-key-auth.ts";
import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";
import { notFound, type EngineRoute, type RouteMethod } from "./engine-routes.ts";
import { featureRoutes } from "./feature-routes.ts";

type BunHandler = (req: BunRequest) => Response | Promise<Response>;
type BunRoutes = Record<string, Partial<Record<RouteMethod, BunHandler>>>;

/** Options for `startEngine`. `routes` defaults to every feature's routes. */
export type StartEngineOptions = {
  config: EngineConfig;
  deps: EngineDeps;
  routes?: EngineRoute[];
};

function unauthorised(): Response {
  return Response.json(
    { error: "Missing or wrong API key" },
    { status: 401, headers: { "www-authenticate": "Bearer" } },
  );
}

/** Turns feature routes into Bun routes under `/engines/:engineId`. */
function toBunRoutes(routes: EngineRoute[], config: EngineConfig, deps: EngineDeps): BunRoutes {
  const bunRoutes: BunRoutes = {};
  for (const route of routes) {
    const fullPath = `/engines/:engineId${route.path}`;
    const methods = (bunRoutes[fullPath] ??= {});
    methods[route.method] = (req) => {
      // Auth before the engine ID check, so callers without a key can't probe for IDs.
      const caller = callerFor(req, config.apiKeys);
      if (caller === null) return unauthorised();
      const params: Record<string, string> = req.params;
      // One engine per deployment: any other ID is a path that doesn't exist here.
      if (params.engineId !== config.engineId) return notFound();
      return route.handle(req, { params, caller, config, deps });
    };
  }
  return bunRoutes;
}

// Healthy means the engine can still read its database, not just that the process is up.
function health(deps: EngineDeps): Response {
  try {
    deps.db.query("SELECT 1").get();
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}

/** Starts the engine HTTP server. Port 0 picks a free port. */
export function startEngine({
  config,
  deps,
  routes = featureRoutes,
}: StartEngineOptions): Server<undefined> {
  return Bun.serve({
    port: config.port,
    routes: {
      ...toBunRoutes(routes, config, deps),
      // Public so the host can check it without a key: only a status, no engine ID or other detail.
      "/health": { GET: () => health(deps) },
      ...sailExtensionRoutes(),
    },
    fetch: (req) => (callerFor(req, config.apiKeys) === null ? unauthorised() : notFound()),
  });
}
