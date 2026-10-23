import type { GemaraType, SchemaError } from "./check-gemara";

/** Turn `cue vet` stderr into one readable error per field. */
export function parseCueErrors(stderr: string): SchemaError[] {
  // `cue vet` prints one `PATH: MESSAGE:` line per error; indented lines below it are file positions.
  const messagesByPath = new Map<string, string[]>();
  for (const line of stderr.split("\n")) {
    if (line === "" || line.startsWith(" ")) continue;
    const match = /^((?:[^\s:"]|"[^"]*")+): (.*?):*$/.exec(line);
    const path = match ? match[1]!.replaceAll('"', "") : "";
    const message = match ? match[2]! : line.replace(/:+$/, "");
    const seen = messagesByPath.get(path) ?? [];
    // cue can repeat the same error once per schema position; keep one.
    if (!seen.includes(message)) messagesByPath.set(path, [...seen, message]);
  }
  return [...messagesByPath].flatMap(([path, messages]) => collapseDisjunction(path, messages));
}

// A bad enum gives one "conflicting values A and X" line per allowed value A, plus an
// "N errors in empty disjunction" line. Fold those into a single readable error.
function collapseDisjunction(path: string, messages: string[]): SchemaError[] {
  const conflicts = messages.flatMap((m) => {
    const match = /^conflicting values (".*?") and (".*?")$/.exec(m);
    return match ? [{ allowed: match[1]!, got: match[2]! }] : [];
  });
  if (conflicts.length > 1) {
    const allowed = conflicts.map((c) => c.allowed).join(", ");
    return [{ path, message: `${conflicts[0]!.got} is not one of ${allowed}` }];
  }
  return messages
    .filter((message) => !/errors in empty disjunction/.test(message))
    .map((message) => ({ path, message }));
}

// Which list each catalog type's hidden group/applicability checks iterate over.
const ENTRY_LIST: Partial<Record<GemaraType, string>> = {
  CapabilityCatalog: "capabilities",
  ControlCatalog: "controls",
  GuidanceCatalog: "guidelines",
  PrincipleCatalog: "principles",
  ThreatCatalog: "threats",
  VectorCatalog: "vectors",
  RiskCatalog: "risks",
};

/** Point an error raised in a hidden Gemara helper field at the field the author actually wrote. */
export function pointAtUserField(error: SchemaError, type: GemaraType): SchemaError {
  // Gemara checks group and applicability ids in hidden helper fields such as `_groupValidation."3"`.
  const list = ENTRY_LIST[type];
  const helper = /^_(group|applicability)Validation\.([\d-]+)$/.exec(error.path);
  if (!list || !helper) return error;
  const [i, j, k] = helper[2]!.split("-");
  const path =
    helper[1] === "group"
      ? `${list}.${i}.group`
      : k === undefined
        ? `${list}.${i}.applicability.${j}`
        : `${list}.${i}.assessment-requirements.${j}.applicability.${k}`;
  const values = /^invalid value \[(.*)\] \(does not satisfy list\.Contains\((.*)\)\)$/.exec(
    error.message,
  );
  if (!values) return { path, message: error.message };
  const declared = values[1]!.replaceAll('"', "").split(",").join(", ");
  return { path, message: `${values[2]} is not one of the declared ids: ${declared}` };
}
