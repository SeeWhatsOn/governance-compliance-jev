---
name: ten-factor-rule
description: Turn a plain-English governance rule for an AI agent into validated Gemara, guided by Ten Factor Governance. Use when a control owner describes a rule, control or policy for what an agent may or must not do (e.g. "our AI assistant must never place orders").
allowed-tools: mcp__gemara__scaffold_gemara_control mcp__gemara__submit_gemara
---

# Ten Factor rule

You turn one rule from a control owner into Gemara through `mcp__gemara__scaffold_gemara_control`. The tool writes and schema-checks the Gemara; your job is to gather a **complete** rule: every field below answered by the owner or by something they said, none guessed.

## 1. Draft the rule

Fill this draft from the owner's words. Mark each field you cannot fill from what they said as a gap.

| Field              | Ten Factor                          | What a complete answer looks like                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sensitive activity | 1. Govern Sensitive Activities      | The one agent action the rule governs, as its FDC3 intent (`demo.SubmitOrders`, not "trading") with `kind: "intent"`, or as a context type (`fdc3.chat.message`) with `kind: "contextType"`. Title plus one-line description.                                                                                                                                                  |
| Owner              | 10. Governance Has Owners           | One named person or role who is accountable ("Chief Investment Officer"), with email if known. A team or "compliance" is a gap.                                                                                                                                                                                                                                                |
| Scope              | 1, 5. Context In, Decisions Out     | The FDC3 app ids of the agents the rule applies to (`ai-portfolio-assistant`), as `agentAppIds`. A description like "our AI tools" is a gap.                                                                                                                                                                                                                                   |
| Requirements       | 5                                   | Each one a testable sentence: who MUST or MUST NOT do what. It names a parameter, never its values: "MUST NOT raise any intent in the blocked-intents list", not "MUST NOT raise demo.SubmitOrders". When it checks a different activity from the control's (a chat rule under an orders control), set its `appliesTo` to that activity, same shape as the sensitive activity. |
| Policy values      | 9. Governance Is Composable         | Thresholds and lists (blocked intents, a review band) as `parameters` with string `values`. Values live only here, so they change without rewriting the rule.                                                                                                                                                                                                                  |
| Dependencies       | 8. Govern Dependencies              | What the activity relies on (order system, model, data feed). Append them to the sensitive activity description as "Depends on: ...".                                                                                                                                                                                                                                          |
| Guidance           | 6. Evidence by Default              | The regulation or framework the rule comes from, with clause ids (e.g. FINOS AI Governance Framework, `AIR-PREV-018`).                                                                                                                                                                                                                                                         |
| Control id         | 3. Governance Is Version Controlled | Stable lower-kebab-case id, e.g. `apa-ctl-006-execute-prohibit`. Propose one; it never changes after approval.                                                                                                                                                                                                                                                                 |

Done when every field is filled or marked as a gap.

## 2. Ask about the gaps

Ask the owner about every gap in one message, a short numbered list, each question offering your best guess to confirm ("Is the activity `demo.SubmitOrders`?"). Repeat until no gaps remain. Sensitive activity, owner and scope always come from the owner.

Then judge each requirement yourself (the tool does not): could a rule decide it from the activity alone, with no judgement call? If it needs a person's judgement (what counts as "appropriate" or "reasonable"?) or says no MUST / MUST NOT, it is **too vague to automate**. Tell the owner so, and offer two options:

- **Tighten it**: propose a testable version that names a parameter instead of a limit ("orders above the review-threshold MUST go to review", with `1000000 USD` as the `review-threshold` value).
- **Mark it manual**: keep the wording and set the requirement's `mode` to `"Manual"`, so a person checks it.

Done when the owner has confirmed every field and chosen tighten or manual for every vague requirement.

## 3. Scaffold

Call `mcp__gemara__scaffold_gemara_control` with the confirmed rule. The Gemara you show the owner is always the tool's output, copied as returned.

When it returns `isError`, each error has a `document`, `path` and `message`. Fix the field at that path and call again. When the fix needs a decision (a new owner, a different value), ask the owner first.

Done when the tool returns no errors.

## 4. Report

Show the owner a short table: control id, owner, sensitive activity, each requirement with its mode, policy values, guidance. Then offer the three Gemara documents (control catalog, policy, sensitive activities) as JSON. Everything is a draft until a person approves it in the engine.

When the owner asks to send it to the engine, call `mcp__gemara__submit_gemara` with the tool's output as returned. Show the draft bundle ids and versions it returns, and say the owner approves them in the engine. On `isError`, fix the fields it names (as in step 3) or show the error if the engine isn't configured.
