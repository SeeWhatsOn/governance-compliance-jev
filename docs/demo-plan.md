# Demo plan

A cut-down version of compliance-engine for demos: governance → Gemara → Clef questions → Clef, with no CEL.

Clef is Cloudflare's decision model on Workers AI, based on the **Jev** model. "Jev-style rules" means rules written as Clef questions.

## Why a separate demo

The full engine (CEL decides, tested and versioned bundles, approval workflow) is right for production, but nine stages are hard to show in a demo. Three stages tell the story clearly. The full engine becomes the "what this grows into" slide.

```mermaid
flowchart LR
    G[Governance<br/>plain English] -->|Ten Factor skill| GM[Gemara]
    GM -->|convert| J[Clef questions<br/>+ thresholds]
    J -->|with each action| C[Clef]
    C -->|scores| T[Thresholds in code]
    T --> O[Approve / Review / Block]
```

## Stages

1. **Describe:** the control owner talks to Claude with the Ten Factor skill. Output: validated Gemara.
2. **Convert:** upload the Gemara to the host, which turns it into Clef questions plus a threshold per rule. A person checks the rules, then they are saved.
3. **Decide:** for each agent action, the engine sends the saved rules and the action to Clef. Clef returns a 0–1 score per question; code applies each rule's thresholds and picks the worst outcome.

## Keep

| Item                        | Why                                    |
| --------------------------- | -------------------------------------- |
| Rules stored on the host    | The caller can't swap in weaker rules  |
| Rule ID + score in output   | Explains the decision on screen        |
| Worst result wins, in code  | The strictest outcome is deterministic |
| One log line per decision   | Basic audit trail                      |
| Clef down means Review      | Fails safe                             |
| Pinned model, temperature 0 | Repeatable demo                        |

## Drop

CEL, converter tests, approval workflow, rule versions, intent routing, Gemara-formatted evidence log.

## Bring over from compliance-engine

- Ten Factor skill: `src/write-rules/skill/SKILL.md`
- Gemara MCP tool and CUE validation: `src/write-rules/`
- Clef adapter: `src/decisions/clef/`
- Example Gemara as demo data: `src/write-rules/examples/gemara/`

## Risks

| Risk                           | Mitigation                                        |
| ------------------------------ | ------------------------------------------------- |
| Model answers vary             | Pin model, temperature 0, rehearse exact actions  |
| Prompt injection via free text | Accept for the demo; point to CEL engine if asked |
| Clef call on every action      | Fine at demo scale                                |

## Open questions

- Rule shape: Clef takes `{ state, questions: { <id>: { type: "noul" | "choice", instructions, criteria? } } }` and returns scores. Each saved rule also needs thresholds (e.g. ≥ 0.8 Block, ≥ 0.5 Review). Agree this before building stage 2.
- Does stage 2 run as a hosted upload, a skill, or both?
