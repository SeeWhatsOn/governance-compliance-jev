import { notFound, type EngineRoute } from "../engine/engine-routes.ts";
import { isJsonObject } from "../rule-sets/json-object.ts";
import { readDecideRequest } from "./decide-request.ts";
import { decideActivity } from "./decide.ts";

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

// The middleware's call: `POST /decide` runs one FDC3 activity through the rules sent with it. The
// engine keeps no rules. `GET /decisions/{decisionId}` reads a logged decision back.

/** Decide on an activity with the rules sent, and fetch a logged decision. */
export const decisionRoutes: EngineRoute[] = [
  {
    method: "POST",
    path: "/decide",
    // The Sail host calls it from the browser.
    cors: true,
    async handle(req, { config, deps }) {
      let body: unknown;
      try {
        body = JSON.parse(await req.text());
      } catch {
        return badRequest("Body must be JSON");
      }
      if (!isJsonObject(body)) return badRequest("Body must be a JSON object");
      const read = readDecideRequest(body);
      if (!read.ok) return badRequest(read.error);
      return Response.json(await decideActivity(read.request, config, deps));
    },
  },
  {
    method: "GET",
    path: "/decisions/:decisionId",
    handle(_req, { params, deps }) {
      const decision = deps.decisionLog.get(params.decisionId ?? "");
      return decision ? Response.json(decision) : notFound();
    },
  },
];
