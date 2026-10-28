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

// Lists whose hidden `_unique...Ids` check lives somewhere other than the type's entry list.
const UNIQUE_ID_LIST: Record<string, string> = {
  "metadata._uniqueRefIds": "metadata.mapping-references",
  "metadata._uniqueGroupsIds": "metadata.applicability-groups",
  _uniqueGroupIds: "groups",
};

/** Point an error raised in a hidden Gemara helper field at the field the author actually wrote. */
export function pointAtUserField(error: SchemaError, type: GemaraType): SchemaError {
  const duplicate = pointAtDuplicateId(error, type);
  if (duplicate) return duplicate;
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

// Gemara maps each id to its index in a hidden field, so a repeated id reads
// "conflicting values 3 and 0" at `_uniqueRefIds.<id>`. Point at the later entry instead.
function pointAtDuplicateId(error: SchemaError, type: GemaraType): SchemaError | undefined {
  const helper = /^((?:metadata\.)?_unique\w+Ids)\.(.+)$/.exec(error.path);
  const indexes = /^conflicting values (\d+) and (\d+)$/.exec(error.message);
  if (!helper || !indexes) return undefined;
  const list = UNIQUE_ID_LIST[helper[1]!] ?? ENTRY_LIST[type];
  if (!list) return undefined;
  const [first, second] = [Number(indexes[1]), Number(indexes[2])].toSorted((a, b) => a - b);
  const id = helper[2]!.replaceAll('"', "");
  return { path: `${list}.${second}.id`, message: `"${id}" is already used by entry ${first}` };
}
