import type { EngineDeps } from "../engine/engine-deps.ts";
import { isJsonObject } from "../rules/json-object.ts";
import { readDecideRequest } from "./decide-request.ts";
import { decideActivity } from "./decide.ts";

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

// The middleware's call: `POST /decide` runs one FDC3 activity through the rules sent with it. The
// engine keeps no rules and no decisions.

/** `POST /decide`: decides on an activity with the rules sent, or answers 400 saying what is wrong. */
export async function handleDecide(req: Request, deps: EngineDeps): Promise<Response> {
  let body: unknown;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return badRequest("Body must be JSON");
  }
  if (!isJsonObject(body)) return badRequest("Body must be a JSON object");
  const read = await readDecideRequest(body);
  if (!read.ok) return badRequest(read.error);
  return Response.json(await decideActivity(read.request, deps));
}
