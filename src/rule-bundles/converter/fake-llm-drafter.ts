import type { DraftReply, DraftRequest, LlmDrafter } from "./llm-drafter.ts";

/** A scripted LLM for tests, plus every request it was sent. */
export type FakeLlmDrafter = { drafter: LlmDrafter; requests: DraftRequest[] };

/** Test-only `LlmDrafter`: answers each request with `script`, so tests are fast and repeatable. */
export function createFakeLlmDrafter(
  script: (request: DraftRequest) => DraftReply,
): FakeLlmDrafter {
  const requests: DraftRequest[] = [];
  return {
    requests,
    async drafter(request) {
      requests.push(structuredClone(request));
      return structuredClone(script(request));
    },
  };
}
