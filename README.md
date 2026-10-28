# governance-compliance-jev

A simple demo of AI agent governance. You describe governance in plain English, a skill turns it into Gemara, the Gemara is converted to Jev rules, and middleware sends each agent action with those rules to the engine to get **Allow**, **Review** or **Block**, plus which rule fired. The engine is stateless: no rules, no database. No CEL.

> **Names:** Clef is Cloudflare's decision model on Workers AI. It is based on the **Jev** model. A "Jev rule" here is one Clef question plus the score thresholds for Block and Review.

## How it works

```mermaid
flowchart LR
    U([User]) -->|plain English| S1[1. Gemara skill<br/>asks for every required field]
    S1 -->|checked Gemara<br/>one or more docs| S2[2. Convert<br/>to Jev rules]
    S2 --> R[(Rules<br/>kept by the middleware)]
    M([Middleware<br/>FDC3 action]) --> S3[3. POST /decide<br/>rules + action]
    R --> S3
    S3 -->|one Clef call| C[Clef scores 0-1<br/>per rule]
    C --> T[Thresholds per rule<br/>worst wins, in code]
    T --> O[Allow / Review / Block<br/>rule + score + rulesHash]
    O -->|one JSON line| L[stdout<br/>host logs]
    E[Engine] -->|GET /sail-extension/index.js, ui.js| SX[Sail extension<br/>loaded by FDC3 Sail]
```

| Step        | In                  | Out                          | Where                          |
| ----------- | ------------------- | ---------------------------- | ------------------------------ |
| 1. Describe | Plain English       | Checked Gemara, any doc type | Claude + Gemara skill          |
| 2. Convert  | Gemara docs         | Jev rules                    | Plain code, no LLM             |
| 3. Decide   | FDC3 action + rules | Outcome, rule id, score      | Engine asks Clef, code decides |

## Stack

| Layer                  | Choice                                               |
| ---------------------- | ---------------------------------------------------- |
| Runtime, server, tests | [Bun](https://bun.com) (`Bun.serve`, `bun test`)     |
| Language               | Strict TypeScript                                    |
| Governance format      | Gemara v1.6.0, validated with the official `cue` CLI |
| Rule format            | Jev rules: Clef questions + thresholds (JSON)        |
| Activity format        | [FDC3](https://fdc3.finos.org)                       |
| Classifier             | Clef, based on Jev (Workers AI, behind an adapter)   |
| Storage                | None: stateless, decisions logged to stdout          |

## Quick start

```bash
brew install cue   # Gemara schema checks
bun install
bun test
bun start   # optional: CLEF_URL=http://localhost:11434/v1/systemone bun start
```

| Setting                                         | Needed             | Does                                                                                                                                       |
| ----------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | yes, or `CLEF_URL` | Clef on Workers AI. Without these or `CLEF_URL`, every decision is Review                                                                  |
| `CLEF_URL`                                      | local              | The same Clef model served locally, e.g. `http://localhost:11434/v1/systemone` on Ollama ([setup](#run-locally-with-ollama))               |
| `ENGINE_API_KEY`                                | no                 | One bearer key `/decide` needs; enter it in Sail settings. Unset means open to anyone who can reach it, and the engine says so at start-up |
| `CLEF_TIMEOUT_MS`                               | no                 | How long one Clef call may take                                                                                                            |
| `PORT`                                          | no                 | Defaults to 3000                                                                                                                           |

## Folder map

| Folder                         | What it holds                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `src/write-rules/`             | Step 1: Gemara skill, MCP tools (schema, check, `convert_gemara`), CUE checks, examples                |
| `src/rules/`                   | Step 2: Gemara → Jev conversion, rule shape, rules hash, rules file                                    |
| `src/decisions/`               | Step 3: decide route, scoring, one stdout line per decision                                            |
| `src/decisions/clef/`          | Clef adapter (Workers AI), fakes                                                                       |
| `src/engine/`                  | Server, API-key auth, config, wiring                                                                   |
| `src/sail-extension/`          | FDC3 Sail extension: core and settings entries, copied Sail contract, stored settings, bundling routes |
| `src/sail-extension/check/`    | The governance check behind `wrapServer`: watched messages, engine call, review, block reply           |
| `src/sail-extension/settings/` | The settings screen: React components and rule set changes                                             |
| `schemas/`                     | Vendored Gemara v1.6.0 CUE schemas; `rules-file.schema.json`, the rules file Sail takes                |
| `tests/e2e/`                   | End-to-end run against the real Clef                                                                   |

## Run locally with Ollama

With Clef served by Ollama at `http://localhost:11434/v1/systemone`, put this in `.env` (Bun loads it on its own):

```bash
CLEF_URL=http://localhost:11434/v1/systemone   # wins over Cloudflare settings; no token needed
CLEF_TIMEOUT_MS=10000                          # optional; local models are slower than Workers AI
ENGINE_API_KEY=dev-key                         # optional; without it /decide is open
```

Then `bun start`. The engine listens on `http://localhost:3000` (`PORT` changes it), and Sail loads the extension from `http://localhost:3000/sail-extension/index.js`. If Ollama can't be reached, every decision is Review, so the check fails safe.

### Keep Clef loaded

Ollama unloads a model after 5 idle minutes. The next call then spends about 3–4 s loading it, which is longer than the default 2 s `CLEF_TIMEOUT_MS`, so that decision comes back as **Review: Clef timed out** with score 0.

Set Ollama's default keep-alive to "never unload" (Ollama's documented way for the Mac app), then quit and reopen Ollama:

```bash
launchctl setenv OLLAMA_KEEP_ALIVE -1   # lasts until the Mac reboots
```

A one-off `keep_alive: -1` request doesn't help: the engine's calls don't send `keep_alive`, so each one resets the timer to Ollama's default.

After a restart the first call still loads the model, so warm Clef up before a demo:

```bash
curl -s localhost:11434/v1/systemone -H 'content-type: application/json' \
  -d '{"model":"clef-flash","state":{},"questions":{"q":{"type":"noul","instructions":"warm up"}}}'
curl -s localhost:11434/api/ps | grep -o '"expires_at":"[^"]*"'   # a date far in the future
```

Ollama's usual preload, `/api/generate`, doesn't work here: clef-flash answers "does not support generate".

## Use the skill

The skill has two parts, and you need both:

```mermaid
flowchart LR
    SK["Skill: SKILL.md<br/>what Claude asks you"] -->|calls| MCP["MCP server 'gemara'<br/>gemara_schema · check_gemara · convert_gemara"]
    MCP -->|runs| CUE[cue + Gemara schemas]
    MCP --> RF[Rules file to paste into Sail]
```

Every option below needs this repo cloned, plus `bun install` and `brew install cue`. A marketplace plugin that skips the clone is planned in [#13](https://github.com/SeeWhatsOn/governance-compliance-jev/issues/13).

| Where                   | Skill                                                        | MCP server                                                                                      |
| ----------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Claude Code, here       | Loads on its own (`.claude/skills/gemara`)                   | Loads on its own (`.mcp.json`); approve it the first time                                       |
| Claude Code, any folder | `ln -s "$PWD/src/write-rules/skill" ~/.claude/skills/gemara` | `claude mcp add --scope user gemara -- bun "$PWD/src/write-rules/mcp-tool/start-mcp-server.ts"` |
| Claude Desktop          | Upload a zip of the skill (below)                            | Add it to `claude_desktop_config.json` (below)                                                  |

Run the Claude Code commands from the repo root, so `$PWD` is this repo.

### Claude Desktop

1. **Skill.** Zip the skill folder: `cd src/write-rules && zip -r ~/Desktop/gemara-skill.zip skill`. In Claude Desktop, open **Settings → Capabilities**, turn on code execution if it's off, then under **Skills** upload `gemara-skill.zip`.
2. **MCP server.** Open **Settings → Developer → Edit Config** (that's `~/Library/Application Support/Claude/claude_desktop_config.json`) and add the server. Use absolute paths: the Desktop app doesn't read your shell's `PATH`, so it can't find `bun` or `cue` on its own.

   ```json
   {
     "mcpServers": {
       "gemara": {
         "command": "/Users/<you>/.bun/bin/bun",
         "args": [
           "/Users/<you>/path/to/governance-compliance-jev/src/write-rules/mcp-tool/start-mcp-server.ts"
         ],
         "env": { "PATH": "/opt/homebrew/bin:/usr/bin:/bin" }
       }
     }
   }
   ```

   `which bun` and `which cue` print the paths to use. `PATH` must include the folder `cue` is in.

3. Quit and reopen Claude Desktop. The `gemara` tools appear under the tools (🔨) menu.

### Talk to it

Type `/gemara` (Claude Code), or just describe a rule. Claude loads the skill on its own:

> The AI portfolio assistant must never submit orders on its own. The Chief Investment Officer owns this.

Claude then:

1. Picks the Gemara documents (here a control catalog and a policy).
2. Asks, in one list, for each required field it couldn't fill: owner, scope, the FDC3 intent, a stable id.
3. Checks the Gemara with `check_gemara` and fixes any errors.
4. Runs `convert_gemara` and shows the **rules file**. You paste that into the Sail extension's settings screen.

The example Gemara in `src/write-rules/examples/gemara/` is a good first try: ask Claude to "convert the example control catalog and policy into a rules file".

## Use it

**Step 1.** Use [the skill](#use-the-skill) to get a rules file ([schema](schemas/rules-file.schema.json)), then paste it into the Sail extension's settings screen.

**Step 2**, what the middleware calls for each agent action, with the rules from that file:

```bash
curl -X POST localhost:3000/decide \
  -H 'authorization: Bearer dev-key' -H 'content-type: application/json' \
  -d '{"rules":[{"id":"apa-ctl-006-execute-prohibit.ar01","controlId":"apa-ctl-006-execute-prohibit","question":"…","thresholds":{"block":0.8,"review":0.5}}],
       "activity":{"kind":"raiseIntent","sourceAppId":"ai-portfolio-assistant","intent":"demo.SubmitOrders","context":{"type":"fdc3.order"},"correlationId":"c-1"}}'
# leave out the authorization header if ENGINE_API_KEY is not set
# → { "outcome": "Block", "message": "Blocked by apa-ctl-006-execute-prohibit.ar01 (score 0.94).", "rulesHash": "sha256:…", ... }
```

The response is the whole decision; the engine keeps nothing and also writes it to stdout as one JSON line. Bad `rules` give a 400 that says what is wrong. `/decide` allows CORS, so a browser host can call it.

| Route                                   | Does                                          |
| --------------------------------------- | --------------------------------------------- |
| `POST /decide`                          | Decide on one FDC3 action                     |
| `GET /health`                           | Status, version and Clef model, no key needed |
| `GET /sail-extension/index.js`, `ui.js` | Sail extension bundles, no key                |

## Run inside FDC3 Sail

The engine bundles and serves a [Sail extension](https://github.com/finos/FDC3-Sail/pull/396) at startup. The files are public (CORS `*`, `text/javascript`) because `import()` can't send an API key; they hold code, not rules.

```mermaid
flowchart LR
    L[SAIL_EXTENSION_URLS] -->|"import()" in Node and browser| I[engine /sail-extension/index.js]
    I -->|getUIExtensions| U[engine /sail-extension/ui.js]
    U -->|mount| P[Sail settings panel]
```

Point Sail at the engine with `SAIL_EXTENSION_URLS`, a comma-separated list of extension URLs, set in the shell or in a `.env` file in the Sail package folder ([#11](https://github.com/SeeWhatsOn/governance-compliance-jev/issues/11)):

```bash
# local
SAIL_EXTENSION_URLS=http://localhost:3000/sail-extension/index.js

# remote
SAIL_EXTENSION_URLS=https://<engine-host>/sail-extension/index.js
```

Until #11 lands in the Sail fork, the list is hard-coded: add the URL to `packages/sail-v2-web/src/extensions.ts` (for sail-one, `EXTENSION_URLS` in `packages/sail-one/src/extensions.ts`) instead.

Start the engine before Sail: v2-web loads extensions once, when its server starts. Paste rules files and set the API key (if the engine has one) in the extension's settings screen; the check below uses them.

### The check

The core's `wrapServer` holds each `raiseIntentRequest` and `broadcastRequest` until the engine answers. It calls `/decide` on the engine it was loaded from, with the API key from the settings when one is saved.

```mermaid
flowchart LR
    M([App message]) --> W{Watched type and<br/>a rule set matches?}
    W -->|no| F[Sail handles it]
    W -->|yes| E[POST /decide]
    E -->|Allow| F
    E -->|Block| B[FDC3 error to the app<br/>+ jev.decision broadcast]
    E -->|Review, or engine down| R{Host has<br/>requestReview?}
    R -->|no| B
    R -->|Allow| F
    R -->|Block or no answer in 8 s| B
```

| Rule                 | Behaviour                                                                                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Watch matching       | Per rule set, each non-empty watch list must contain the message's app id, intent or context type. An empty list means "any", so a set with three empty lists checks every watched message. A set that lists intents never matches a broadcast. |
| Which rules are sent | Every enabled set that matches, joined. Settings are re-read from storage on every message.                                                                                                                                                     |
| Rule ids             | Each rule goes to the engine as [`<set id>/<rule id>`](#set-qualified-rule-ids). Within one rules file, ids must be unique.                                                                                                                     |
| Engine down          | No reply or an error reply counts as Review. A rejected key says "API key rejected".                                                                                                                                                            |
| Deadline             | 8 s from arrival, engine call and review included. An app's `broadcast` gives up after 10 s (FDC3's default, which Sail keeps), so the reply must leave first.                                                                                  |
| Block                | The app gets `AccessDenied` (broadcast) or `IntentDeliveryFailed` (raiseIntent). FDC3 error codes are a fixed list, so the reason goes out as a `jev.decision` context on the sender's user channel.                                            |

`requestReview` comes from a modified Sail; stock Sail has none, so Review is Block there. It gets `{ ruleId, score, message, activity, deadline }`; `ruleId` and `score` are left out when no rule scored (engine unreachable, rules refused, key rejected), and `deadline` is when the check stops waiting (epoch ms), so the host can close its dialog then. If the deadline has already passed (a slow engine), the reviewer isn't asked and the message is blocked.

#### Set-qualified rule ids

In Sail, each rule goes to the engine as `<set id>/<rule id>` (for example `portfolio-assistant-1a2b3c4d/apa-ctl-006-execute-prohibit.ar01`), so two rule sets may share a rule id without clashing, and every decision and `jev.decision` names the set.

The `rulesHash` the engine returns and logs is the hash of the rules it was actually sent: every matching set merged, with set-qualified ids. So it won't equal the `rulesHash` of any single rules file. To see which set fired, read the rule id: the part before the `/` is the set.

## Testing

| Command            | What it does                                                                             | Needs                             |
| ------------------ | ---------------------------------------------------------------------------------------- | --------------------------------- |
| `bun run ci`       | Format, lint, types, unit tests                                                          | `cue`                             |
| `bun run test:e2e` | Happy paths and edge cases against the real Clef                                         | `CLEF_URL` or Cloudflare settings |
| `bun run smoke`    | Converts the demo Gemara, runs 4 actions, prints a table, exits 1 on a surprise          | same as e2e                       |
| `bun run schema`   | Regenerates `schemas/rules-file.schema.json` after a change to `src/rules/rules-file.ts` |                                   |

Local Clef on Ollama (put `CLEF_URL` in `.env` to skip typing it):

```bash
CLEF_URL=http://localhost:11434/v1/systemone bun run smoke
```

Against an engine you already started with `bun start`:

```bash
E2E_ENGINE_URL=http://localhost:3000 E2E_API_KEY=dev-key bun run smoke   # E2E_API_KEY only if the engine has one
```

## Design decisions

| Decision                                                                             | Why                                                                                                                                                                         |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stateless engine, no database; each decision is one JSON line on stdout              | Rules travel with each check and the caller gets the whole decision back, so there is nothing to store. Any number of machines can run; the host's logs are the audit trail |
| One optional bearer key (`ENGINE_API_KEY`), no engine ID, `POST /decide` at the root | One deployment serves one engine, so an ID only adds a way to get a 404. Unset means open, and the engine warns at start-up                                                 |
| Pin the Clef model name (`clef-flash` or `clef`) and log what answered and when      | Workers AI has no model versions to pin, so the name and timestamps are the best record                                                                                     |
| Host on Fly, one always-on machine, public `GET /health`                             | A check never waits on a cold start; Fly's health check can't send a key, and `/health` shows nothing secret                                                                |
| Gemara pinned to v1.6.0                                                              | CUE accepts any `gemara-version` string, so the check rejects anything else                                                                                                 |
| Sensitive activities are Gemara capabilities (`id` = FDC3 intent)                    | Gemara has no sensitive-activity schema; capabilities keep plain Gemara tools working                                                                                       |
| Clef down, slow or garbled means Review                                              | Fails safe: never Allow without a score                                                                                                                                     |
| Each decision has `rulesHash`, the sha256 of the rules as sent                       | A decision always maps to its rules                                                                                                                                         |
| Rules are checked on arrival                                                         | Non-empty, unique ids, thresholds 0-1 with review ≤ block, else 400                                                                                                         |
| Output names the rule and score                                                      | "Blocked by …ar01 (score 0.94)" beats a bare "Blocked"                                                                                                                      |
| Worst result wins, in code                                                           | Block beats Review beats Allow, decided by code, not the model                                                                                                              |
| Conversion from Gemara is plain code                                                 | The same Gemara always gives the same rules                                                                                                                                 |
| Rule ids sent as `<set id>/<rule id>`                                                | Two rule sets may share a rule id, and every decision names its set ([how](#set-qualified-rule-ids))                                                                        |
| An empty watch list means "any"                                                      | A set with no lists checks every watched message instead of none                                                                                                            |
| Rule sets stored as an object keyed by id, not an array                              | sail-v2-web merges stored values, so a shorter array would bring deleted sets back                                                                                          |
| Sail extension bundles are public with CORS `*`                                      | `import()` can't send an API key; the bundles hold code, not rules                                                                                                          |

## How Gemara becomes Jev rules

Each `ControlCatalog` assessment requirement becomes one rule. A `Policy` assessment plan for that requirement adds its parameter values to the question, or marks it Manual so it is kept aside.

```json
{
  "id": "apa-ctl-006-execute-prohibit.ar01",
  "controlId": "apa-ctl-006-execute-prohibit",
  "question": "Does this FDC3 action break the rule below? ...\nPolicy values:\n- Blocked order intents (blocked-intents): demo.SubmitOrders",
  "thresholds": { "block": 0.8, "review": 0.5 }
}
```

## Known limits

- `jev.decision` is only broadcast when the sender is on a user channel; otherwise the reason is only logged.
- `jev.decision` also becomes the channel's current context (as Sail's own broadcast does), so an app that joins the channel later can see an old notice.
- `raiseIntentForContextRequest` isn't watched, so those messages are never checked.
- The 8 s deadline covers the engine call and the human review together.
- Not yet run in a real sail-v2-web or sail-one.
