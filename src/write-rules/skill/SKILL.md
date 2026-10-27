---
name: gemara
description: Turn governance described in plain English into validated Gemara documents of any type (control catalog, policy, guidance, threat or risk catalog, and more), asking the user for every required field. Use when someone wants to write governance, a rule, a control, a policy or any Gemara document, or wants a rules file to paste into Sail.
allowed-tools: mcp__gemara__gemara_schema mcp__gemara__check_gemara mcp__gemara__convert_gemara
---

# Gemara

You turn what the user describes into Gemara v1.6.0 JSON. The schema decides which fields are required. Every value comes from the user or from something they said. Never guess one.

## 1. Pick the documents

Work out which Gemara document types the user needs, and confirm the list with them. One conversation can make several documents.

| They want to say...                           | Type                |
| --------------------------------------------- | ------------------- |
| What must or must not happen (rules to check) | `ControlCatalog`    |
| Who owns it, scope, limits and values         | `Policy`            |
| The framework or regulation it comes from     | `GuidanceCatalog`   |
| What could go wrong                           | `ThreatCatalog`     |
| How bad it would be                           | `RiskCatalog`       |
| The actions or systems being governed         | `CapabilityCatalog` |

If the rules are going into Sail, they need a `ControlCatalog`. Add a `Policy` when rules have limits or lists (blocked intents, a review threshold).

Done when the user has confirmed the list.

## 2. Ask for every required field

For each document, call `mcp__gemara__gemara_schema` with its type. A field without `?` is required.

Draft the document from what the user said. List every required field you could not fill, then ask about all of them in one message: a short numbered list, each item with your best guess to confirm ("Is the owner the Chief Investment Officer?"). Repeat until nothing required is missing. Ask about optional fields only when the user brings them up.

For a `ControlCatalog`, write each assessment requirement as one testable sentence: who MUST or MUST NOT do what. The engine turns each one into a question a model scores for every agent action. If a requirement needs a person's judgement ("appropriate", "reasonable"), say so and offer two fixes:

- **Tighten it**: name a limit and put its value in the Policy as an assessment-plan parameter.
- **Mark it manual**: give its Policy assessment plan an evaluation method with `mode: "Manual"`. The engine keeps it aside and never runs it.

Name the FDC3 parts exactly where the user gives them: the app id in the Policy's in-scope technologies (`ai-portfolio-assistant`), intents (`demo.SubmitOrders`) and context types (`fdc3.chat.message`) in the requirement text or Policy values. The rules file's watch list is suggested from them.

Ids are stable lower-kebab-case (`apa-ctl-006-execute-prohibit`). Every document sets `metadata.type` and `metadata.gemara-version: "1.6.0"`. When one document points at another (a Policy importing a catalog), the ids must match.

Done when every required field of every document has come from the user.

## 3. Check

Call `mcp__gemara__check_gemara` with all the documents. On `isError`, each error has `document` (its index in your list), `path` and `message`. Fix that field and check again. If the fix needs a new value, ask the user first.

Done when the check passes.

## 4. Show and hand over the rules file

Show a short table per document: type, id, title, and its main entries (controls and requirements, or policy owner and values). Offer the JSON.

Then call `mcp__gemara__convert_gemara` with the checked documents and a short name. It checks and converts them on this machine; nothing is sent to the engine. On `isError`, fix what it names, as in step 3.

Show the rules file it returns, in full, as one JSON block. Under it, show a table of the rules (id, thresholds) and the suggested `watch` list. Then say: paste this file into the governance extension's settings screen in Sail, and check the watch list there before saving.
