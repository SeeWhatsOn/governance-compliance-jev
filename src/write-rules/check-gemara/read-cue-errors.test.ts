import { expect, test } from "bun:test";
import { parseCueErrors } from "./read-cue-errors";

test("an error cue repeats once per schema position comes back once", () => {
  const stderr = [
    "controls.0.objective: incomplete value string:",
    "    ./controlcatalog.cue:40:2",
    "controls.0.objective: incomplete value string:",
    "    ./controlcatalog.cue:41:2",
  ].join("\n");

  expect(parseCueErrors(stderr)).toEqual([
    { path: "controls.0.objective", message: "incomplete value string" },
  ]);
});
