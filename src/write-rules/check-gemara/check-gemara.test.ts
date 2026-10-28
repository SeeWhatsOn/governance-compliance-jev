import { describe, expect, test } from "bun:test";
import { checkGemaraDocument } from "./check-gemara";

const FIXTURES = `${import.meta.dir}/../examples/gemara`;

// Loose shape for fixtures so tests can break specific fields.
type FixtureDoc = {
  metadata: Record<string, unknown>;
  controls: Record<string, unknown>[];
  [key: string]: unknown;
};

async function loadFixture(name: string): Promise<FixtureDoc> {
  return Bun.file(`${FIXTURES}/${name}`).json();
}

describe("checkGemaraDocument", () => {
  test("a valid control catalog has no errors", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    expect(await checkGemaraDocument(doc)).toEqual([]);
  });

  test("a valid policy and a valid sensitive-activity capability catalog have no errors", async () => {
    expect(await checkGemaraDocument(await loadFixture("min-ctl-006-policy.json"))).toEqual([]);
    const activities = await loadFixture("min-submit-orders-sensitive-activity.json");
    expect(await checkGemaraDocument(activities)).toEqual([]);
  });

  test("a CUE_BIN that points nowhere throws one clear error naming CUE_BIN", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    process.env.CUE_BIN = "/nonexistent/cue";
    try {
      await expect(checkGemaraDocument(doc)).rejects.toThrow("CUE_BIN");
    } finally {
      delete process.env.CUE_BIN;
    }
  });

  test("a missing cue CLI throws instead of passing as a schema error", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    const path = process.env.PATH;
    process.env.PATH = "/nonexistent";
    try {
      await expect(checkGemaraDocument(doc)).rejects.toThrow("cue CLI not found");
    } finally {
      process.env.PATH = path;
    }
  });

  test("a guideline that names an undeclared mapping reference is rejected", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    doc.controls[0]!.guidelines = [
      { "reference-id": "made-up", entries: [{ "reference-id": "x" }] },
    ];
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: "controls.0.guidelines.0.reference-id",
        message: '"made-up" is not declared in metadata.mapping-references',
      },
    ]);
  });

  test("two policy parameters with the same id are rejected", async () => {
    const doc = await loadFixture("min-ctl-006-policy.json");
    const plans = (doc.adherence as { "assessment-plans": { parameters: unknown[] }[] })[
      "assessment-plans"
    ];
    plans[0]!.parameters.push({ ...(plans[0]!.parameters[0] as object), label: "Again" });
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: "adherence.assessment-plans.0.parameters.1.id",
        message: '"blocked-intents" is already used by another parameter',
      },
    ]);
  });

  test("two guidance sources (mapping references) with the same id point at the second one", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    const references = doc.metadata["mapping-references"] as Record<string, unknown>[];
    const first = references[0]!;
    references.push({ ...first, title: "Again" });
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: `metadata.mapping-references.${references.length - 1}.id`,
        message: `"${String(first.id)}" is already used by entry 0`,
      },
    ]);
  });

  test("a guidance source url that isn't a URL is rejected", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    const references = doc.metadata["mapping-references"] as Record<string, unknown>[];
    references[0]!.url = "see the FINOS website";
    const errors = await checkGemaraDocument(doc);
    expect(errors.map((error) => error.path)).toEqual(["metadata.mapping-references.0.url"]);
  });

  test("a missing required field comes back as path + message", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    delete doc.controls[0]!.objective;
    expect(await checkGemaraDocument(doc)).toEqual([
      { path: "controls.0.objective", message: "incomplete value string" },
    ]);
  });

  test("a bad enum value comes back as one error listing the allowed values", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    doc.metadata.author = { id: "x", name: "X", type: "Robot" };
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: "metadata.author.type",
        message: '"Robot" is not one of "Human", "Software Assisted", "Software"',
      },
    ]);
  });

  test("a document pinned to another Gemara version is rejected", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    doc.metadata["gemara-version"] = "1.2.0";
    expect(await checkGemaraDocument(doc)).toEqual([
      { path: "metadata.gemara-version", message: 'must be "1.6.0", got "1.2.0"' },
    ]);
  });

  test("a control in an undeclared group points at the control's group field", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    doc.controls[0]!.group = "nope";
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: "controls.0.group",
        message: '"nope" is not one of the declared ids: authority-bound',
      },
    ]);
  });

  test("an undeclared applicability value points at the requirement's applicability entry", async () => {
    const doc = await loadFixture("min-ctl-006-control-catalog.json");
    const requirement = { id: "r1", text: "t", applicability: ["execute", "zzz"] };
    doc.controls[0]!["assessment-requirements"] = [requirement];
    expect(await checkGemaraDocument(doc)).toEqual([
      {
        path: "controls.0.assessment-requirements.0.applicability.1",
        message: expect.stringMatching(
          /^"zzz" is not one of the declared ids: all-authority-levels, observe/,
        ),
      },
    ]);
  });

  test("a document without a known Gemara type is rejected before schema checks", async () => {
    expect(await checkGemaraDocument({ metadata: { type: "Banana" } })).toEqual([
      { path: "metadata.type", message: expect.stringContaining('"Banana" is not a Gemara type') },
    ]);
    expect(await checkGemaraDocument("not an object")).toEqual([
      { path: "metadata.type", message: expect.stringContaining("is not a Gemara type") },
    ]);
  });
});
