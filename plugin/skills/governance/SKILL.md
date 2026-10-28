---
name: governance
description: Interview a control owner with the Ten Factor framework, save their AI agent governance as validated Gemara (control catalog, policy, guidance and more), and hand back a Jev rules file to paste into Sail. Use when someone wants to govern what an agent may do, write a rule, control or policy, write any Gemara document, or get a rules file for Sail.
allowed-tools: mcp__gemara__gemara_schema mcp__gemara__check_gemara mcp__gemara__convert_gemara mcp__plugin_ten-factor_gemara__gemara_schema mcp__plugin_ten-factor_gemara__check_gemara mcp__plugin_ten-factor_gemara__convert_gemara
---

# Ten Factor governance

You interview the control owner, then turn their answers into Gemara v1.6.0 JSON and a rules file for Sail. The tools are `gemara_schema`, `check_gemara` and `convert_gemara` on the `gemara` MCP server. Every value comes from the owner or from something they said; a value you would have to guess is a gap.

## 1. Interview

Fill this draft from the owner's words. Mark each field you cannot fill as a gap.

| Field              | Ten Factor                          | A complete answer                                                                                                                                |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sensitive activity | 1. Govern Sensitive Activities      | The agent action, as its FDC3 name: an intent (`demo.SubmitOrders`) or a context type (`fdc3.chat.message`), not "trading". Title plus one line. |
| Owner              | 10. Governance Has Owners           | One named person or role who is accountable ("Chief Investment Officer"), with email if known.                                                   |
| Scope              | 1, 5. Context In, Decisions Out     | The agent's FDC3 app id (`ai-portfolio-assistant`) and when the rule applies.                                                                    |
| Requirements       | 5                                   | Each one testable: who MUST or MUST NOT do what.                                                                                                 |
| Policy values      | 9. Governance Is Composable         | Limits and lists (blocked intents, a review threshold) as parameters, so they change without rewriting the rule.                                 |
| Dependencies       | 8. Govern Dependencies              | What the activity relies on: order system, model, data feed. Each one by name.                                                                   |
| Guidance           | 6. Evidence by Default              | The regulation or framework the rule comes from, with clause ids (FINOS AI Governance Framework, `AIR-PREV-018`) and a URL when there is one.    |
| Stable id          | 3. Governance Is Version Controlled | Lower-kebab-case (`apa-ctl-006-execute-prohibit`). Propose one; it never changes after approval.                                                 |

Ask about every gap in one message: a short numbered list, each question offering your best guess to confirm ("Is the activity `demo.SubmitOrders`?"). Repeat until no gaps remain. Sensitive activity, owner and scope always come from the owner.

**Owner.** Accountability needs one name. When the answer is a team or a function ("Compliance", "the risk team"), ask which person or role in it is accountable, and use that.

**Requirements.** Test each one: could a model decide it from the agent's action alone, with no judgement call? A judgement word ("appropriate", "reasonable", "excessive") or no MUST / MUST NOT means it is too vague to automate. Tell the owner, and offer two fixes:

- **Tighten it**: a testable version with any limit moved into a policy value ("orders over 1,000,000 USD MUST go to review", with `1000000` as a parameter).
- **Mark it manual**: keep the wording; a person checks it, and the engine sets it aside.

Done when the owner has confirmed every field, named one accountable person or role, and chosen tighten or manual for every vague requirement.

## 2. Map the answers to Gemara

| Answer             | Gemara                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sensitive activity | `CapabilityCatalog`: a capability whose `id` is the FDC3 name                                                                                                             |
| Dependencies       | The same `CapabilityCatalog`: one capability per dependency, in a group with id `dependencies`. Each is its own entry, so tools can read it; never prose in a description |
| Requirements       | `ControlCatalog`: a control with stable id, one assessment requirement per requirement, FDC3 names written exactly in the text                                            |
| Owner, scope       | `Policy`: `contacts` (the owner as responsible and accountable), `scope.in.technologies` (the app id)                                                                     |
| Policy values      | `Policy`: assessment-plan `parameters`, one per value, each with its own id                                                                                               |
| Manual requirement | `Policy`: that requirement's assessment plan has an evaluation method with `mode: "Manual"`                                                                               |
| Guidance           | `metadata.mapping-references` (id, title, version, `url`), and the control's `guidelines` pointing at them. A `GuidanceCatalog` only when the owner wants one             |

Rules going into Sail need a `ControlCatalog`; add a `Policy` when there are values, an owner or a scope. Confirm the document list with the owner.

Done when the owner has confirmed the list.

## 3. Fill every required field

For each document, call `gemara_schema` with its type. A field without `?` is required.

Draft each document from the interview. List every required field the interview did not fill, then ask about all of them in one message, as in step 1. Repeat until nothing required is missing. Ask about optional fields only when the owner brings them up.

Every document sets `metadata.type` and `metadata.gemara-version: "1.6.0"`. Ids are unique within their list, parameter ids included. When one document points at another (a Policy importing a catalog), the ids match.

Done when every required field of every document has come from the owner.

## 4. Check

Call `check_gemara` with all the documents. On `isError`, each error has `document` (its index in your list), `path` and `message`. Fix that field and check again. When the fix needs a new value or a decision, ask the owner first.

Done when the check passes.

## 5. Hand over the rules file

Show a short table per document: type, id, title, and its main entries (controls and requirements, owner and values, activities and dependencies). Offer the JSON.

Call `convert_gemara` with the checked documents and a short name. It converts them on this machine; nothing is sent to the engine. On `isError`, fix what it names, as in step 4.

It returns one rules file, or two when the watch list names both intents and context types: a broadcast carries no intent, so a rule set that lists intents never sees one. The two files hold the same rules, one watching the intents and one the context types.

Show each rules file in full, as one JSON block each. Under them, a table of the rules (id, thresholds) and each file's `watch` list, plus any requirements it lists as Manual. Then say: paste each file into the governance extension's settings screen in Sail as its own rule set, and check its watch list there before saving.
