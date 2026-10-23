import type { RequirementResult } from "../../rule-bundles/rule-bundle.ts";

// The Gemara v1.6.0 EvaluationLog shapes the engine writes. Shape recorded in docs/adr/0004-evaluation-log-shape.md.

/** A Gemara mapping to an entry in a referenced document. */
export type EntryMapping = { "reference-id": string; "entry-id": string };

/** Raw data cited for an assessment (Gemara `#Evidence`). */
export type Evidence = {
  id: string;
  type: string;
  "collected-at": string;
  payload?: unknown;
  source?: { "reference-id": string; "entry-id"?: string; coordinate?: string };
};

/** One requirement's assessment (Gemara `#AssessmentLog`). */
export type AssessmentLog = {
  requirement: EntryMapping;
  plan?: EntryMapping;
  description: string;
  result: RequirementResult;
  message: string;
  applicability: string[];
  steps: string[];
  "steps-executed": number;
  start: string;
  end: string;
  "confidence-level": "Undetermined" | "High";
  evidence: Evidence[];
};

/** One control's evaluation (Gemara `#ControlEvaluation`). */
export type ControlEvaluation = {
  name: string;
  result: RequirementResult;
  message: string;
  control: EntryMapping;
  "assessment-logs": AssessmentLog[];
};

/** A Gemara v1.6.0 EvaluationLog: the evidence for one decision. */
export type EvaluationLog = {
  metadata: {
    id: string;
    type: "EvaluationLog";
    "gemara-version": string;
    date: string;
    description: string;
    author: { id: string; name: string; type: "Software"; version: string };
    "mapping-references": { id: string; title: string; version: string }[];
  };
  target: { id: string; name: string; type: "Software"; environment: string };
  result: RequirementResult;
  evaluations: ControlEvaluation[];
};
