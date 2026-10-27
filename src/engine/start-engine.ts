import type { BunRequest, Server } from "bun";
import { sailExtensionRoutes } from "../sail-extension/extension-routes.ts";
import { callerFor } from "./api-key-auth.ts";
import type { EngineConfig } from "./engine-config.ts";
import type { EngineDeps } from "./engine-deps.ts";
import { notFound, type EngineRoute, type RouteMethod } from "./engine-routes.ts";
import { featureRoutes } from "./feature-routes.ts";

type BunHandler = (req: BunRequest) => Response | Promise<Response>;
type BunRoutes = Record<string, Partial<Record<RouteMethod | "OPTIONS", BunHandler>>>;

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

// Any origin: callers prove who they are with a bearer key, never a cookie, so CORS adds no access.
const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "600",
};

function withCors(res: Response): Response {
  for (const [name, value] of Object.entries(corsHeaders)) res.headers.set(name, value);
  return res;
}

/** Turns feature routes into Bun routes under `/engines/:engineId`. */
function toBunRoutes(routes: EngineRoute[], config: EngineConfig, deps: EngineDeps): BunRoutes {
  const bunRoutes: BunRoutes = {};
  for (const route of routes) {
    const fullPath = `/engines/:engineId${route.path}`;
    const methods = (bunRoutes[fullPath] ??= {});
    const handle: BunHandler = (req) => {
      // Auth before the engine ID check, so callers without a key can't probe for IDs.
      const caller = callerFor(req, config.apiKeys);
      if (caller === null) return unauthorised();
      const params: Record<string, string> = req.params;
      // One engine per deployment: any other ID is a path that doesn't exist here.
      if (params.engineId !== config.engineId) return notFound();
      return route.handle(req, { params, caller, config, deps });
    };
    if (!route.cors) {
      methods[route.method] = handle;
      continue;
    }
    // Every answer gets the headers, refusals too, so the browser can read why it was refused.
    methods[route.method] = async (req) => withCors(await handle(req));
    // The browser's preflight never carries the key, so it is answered without one.
    methods.OPTIONS = () => withCors(new Response(null, { status: 204 }));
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
