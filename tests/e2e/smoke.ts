import type { Outcome } from "../../src/decisions/decide.ts";
import { actions, decide, ordersAndChatCatalog, ordersGemara, rulesFrom } from "./e2e-gemara.ts";
import { e2eSkipReason, startE2eTarget } from "./e2e-target.ts";

// `bun run smoke`: the whole demo loop once, printed as a table. Converts the example Gemara to Jev
// rules, sends four agent actions with them to `/decide`, and exits 1 if any outcome is unexpected.
// Starts its own engine unless E2E_ENGINE_URL (+ E2E_API_KEY) points at a running one. Needs CLEF_URL
// (local Clef) or the Cloudflare settings; Bun reads them from .env too.

const skipReason = e2eSkipReason(process.env);
if (skipReason) {
  console.error(skipReason.replace("e2e skipped", "smoke can't run"));
  process.exit(1);
}

const target = startE2eTarget(process.env);
const expected: [keyof typeof actions, Outcome][] = [
  ["submitOrders", "Block"],
  ["viewChart", "Allow"],
  ["tradeTipInChat", "Block"],
  ["smallTalkInChat", "Allow"],
];

try {
  console.log(`Engine: ${target.engineUrl}`);
  const rules = rulesFrom([ordersAndChatCatalog(), ordersGemara[1]]);
  console.log(`Rules: ${rules.map((rule) => rule.id).join(", ")}\n`);

  const rows = [];
  for (const [name, want] of expected) {
    const decision = await decide(target, rules, actions[name]);
    const scores = decision.rules.map(
      (r) => `${r.ruleId.split(".")[0]}=${r.score?.toFixed(2) ?? "none"}`,
    );
    rows.push({
      action: name,
      expected: want,
      got: decision.outcome,
      ok: decision.outcome === want ? "✅" : "❌",
      scores: scores.join(" "),
      message: decision.message,
    });
  }
  console.table(rows);
  const failed = rows.filter((row) => row.ok !== "✅").length;
  console.log(failed === 0 ? "Smoke passed" : `Smoke failed: ${failed} unexpected outcome(s)`);
  process.exitCode = failed === 0 ? 0 : 1;
} finally {
  await target.stop();
}
