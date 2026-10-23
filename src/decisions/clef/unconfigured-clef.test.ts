import { expect, test } from "bun:test";
import { unconfiguredClef } from "./unconfigured-clef.ts";

test("with no Clef configured, every call answers unavailable, so Clef-backed rules go to Review", async () => {
  const answer = await unconfiguredClef("unconfigured").ask({
    state: {},
    questions: [{ id: "q", text: "Q?" }],
  });

  expect(answer).toEqual({
    ok: false,
    reason: "unavailable",
    detail: "Clef is not configured on this engine",
  });
});
