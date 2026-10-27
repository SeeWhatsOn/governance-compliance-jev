# Demo plan

A cut-down version of compliance-engine for demos: governance → Gemara → Jev → Clef, with no CEL.

## Why a separate demo

The full engine (CEL decides, tested and versioned bundles, approval workflow) is right for production, but nine stages are hard to show in a demo. Three stages tell the story clearly. The full engine becomes the "what this grows into" slide.

```mermaid
flowchart LR
    G[Governance<br/>plain English] -->|Ten Factor skill| GM[Gemara]
    GM -->|convert| J[Jev rules JSON]
    J -->|with each action| C[Clef]
    C --> O[Approve / Review / Block]
```

## Stages

1. **Describe:** the control owner talks to Claude with the Ten Factor skill. Output: validated Gemara.
2. **Convert:** upload the Gemara to the host, which turns it into Jev rules (JSON). A person checks the rules, then they are saved.
3. **Decide:** for each agent action, the engine sends the saved rules and the action to Clef. Clef returns an outcome, rule ID and reason per rule; code picks the worst.

## Keep

| Item                        | Why                                    |
| --------------------------- | -------------------------------------- |
| Rules stored on the host    | The caller can't swap in weaker rules  |
| Rule ID + reason in output  | Explains the decision on screen        |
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

- What exactly is the Jev format? Define its JSON shape before building stage 2.
- Does stage 2 run as a hosted upload, a skill, or both?
