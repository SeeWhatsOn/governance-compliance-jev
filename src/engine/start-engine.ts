import type { Server } from "bun";
import { handleDecide } from "../decisions/decision-routes.ts";
import { sailExtensionRoutes } from "../sail-extension/extension-routes.ts";
import { hasApiKey } from "./api-key-auth.ts";
import type { EngineConfig } from "./engine-config.ts";
import type { DecideDeps } from "../decisions/decide.ts";

/** Options for `startEngine`. */
export type StartEngineOptions = {
  config: EngineConfig;
  deps: DecideDeps;
};

function unauthorised(): Response {
  return Response.json(
    { error: "Missing or wrong API key" },
    { status: 401, headers: { "www-authenticate": "Bearer" } },
  );
}

// Any origin: the only credential is a bearer key, never a cookie, so CORS adds no access.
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

/** Starts the engine HTTP server. Port 0 picks a free port. */
export function startEngine({ config, deps }: StartEngineOptions): Server<undefined> {
  return Bun.serve({
    port: config.port,
    routes: {
      // The Sail host calls /decide from the browser, so it allows CORS. Every answer gets the
      // headers, refusals too, so the browser can read why it was refused.
      "/decide": {
        POST: async (req) =>
          withCors(hasApiKey(req, config.apiKey) ? await handleDecide(req, deps) : unauthorised()),
        // The browser's preflight never carries the key, so it is answered without one.
        OPTIONS: () => withCors(new Response(null, { status: 204 })),
      },
      // Public so the host can check it without a key. The Clef model is the one the running client
      // is pinned to, so it can't drift from what decisions use.
      "/health": {
        GET: () =>
          Response.json({ status: "ok", version: config.version, clefModel: deps.clef.model }),
      },
      ...sailExtensionRoutes(),
    },
    fetch: () => Response.json({ error: "Not found" }, { status: 404 }),
  });
}
