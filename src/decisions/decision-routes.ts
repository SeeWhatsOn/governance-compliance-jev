import { notFound, type EngineRoute } from "../engine/engine-routes.ts";
import { isJsonObject } from "../rule-sets/json-object.ts";
import { readActivityRequest } from "./activity-request.ts";
import { decideActivity } from "./decide.ts";

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

// The middleware's call: `POST /rule-sets/{ruleSetId}/decide` runs one FDC3 activity through the rules
// saved under that UUID. `GET /decisions/{decisionId}` reads a logged decision back.

/** Decide on an activity with one rule set, and fetch a logged decision. */
export const decisionRoutes: EngineRoute[] = [
  {
    method: "POST",
    path: "/rule-sets/:ruleSetId/decide",
    async handle(req, { params, config, deps }) {
      const ruleSet = deps.ruleSets.get(params.ruleSetId ?? "");
      if (!ruleSet) return notFound();
      let body: unknown;
      try {
        body = JSON.parse(await req.text());
      } catch {
        return badRequest("Body must be JSON");
      }
      if (!isJsonObject(body)) return badRequest("Body must be a JSON object");
      const read = readActivityRequest(body);
      if (!read.ok) return badRequest(read.error);
      return Response.json(await decideActivity(ruleSet, read.request, config, deps));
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
