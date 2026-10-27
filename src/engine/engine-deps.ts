import type { Clef } from "../decisions/clef/clef.ts";

/** Everything the engine talks to outside its own code. Tests swap these for fakes. */
export type EngineDeps = {
  /** Scores each rule's question for an action; the fake in tests, Workers AI in production. */
  clef: Clef;
};
