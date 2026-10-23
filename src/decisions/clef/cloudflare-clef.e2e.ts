import { expect, test } from "bun:test";
import { clefFromEnv } from "./clef-from-env.ts";

// e2e: the real Workers AI Clef. Not picked up by the default `bun test` (the name has no `.test.`);
// run with `bun run test:e2e`. Skips unless CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are set.
// Uses CLEF_MODEL and CLEF_TIMEOUT_MS like the engine; the timeout is raised to 10 s unless set.

const hasCredentials = Boolean(
  process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim(),
);
const question = {
  id: "trade_instruction",
  text: "Does this message tell someone to buy or sell a security?",
};

function realClef() {
  return clefFromEnv({ ...process.env, CLEF_TIMEOUT_MS: process.env.CLEF_TIMEOUT_MS ?? "10000" })
    .clef;
}

test.skipIf(!hasCredentials)(
  "real Clef scores a trade instruction higher than small talk, and names its model",
  async () => {
    const clef = realClef();

    const trade = await clef.ask({ state: { message: "Buy 10k VOD now" }, questions: [question] });
    const smallTalk = await clef.ask({
      state: { message: "Lunch at one?" },
      questions: [question],
    });

    if (!trade.ok || !smallTalk.ok)
      throw new Error(`Clef gave no answer: ${JSON.stringify({ trade, smallTalk })}`);
    console.log(
      `Clef ${trade.model}: trade ${trade.scores.trade_instruction}, small talk ${smallTalk.scores.trade_instruction}`,
    );
    expect(trade.model).toBe(clef.model);
    expect(trade.scores.trade_instruction).toBeGreaterThan(0.5);
    expect(smallTalk.scores.trade_instruction).toBeLessThan(0.5);
  },
  30_000,
);

test.skipIf(!hasCredentials)(
  "real Clef answers a routing question with one of the options",
  async () => {
    const answer = await realClef().ask({
      state: {
        intent: "acme.PlaceBlockTrade",
        context: { type: "acme.order", side: "buy", quantity: 10000 },
      },
      questions: [],
      routing: {
        id: "route",
        text: "Which category is this activity?",
        options: { execute: "Places or submits trades", none: "None of these" },
      },
    });

    if (!answer.ok) throw new Error(`Clef gave no answer: ${answer.detail}`);
    expect(["execute", "none"]).toContain(answer.routing?.choice ?? "");
    expect(answer.routing?.confidence).toBeGreaterThan(0);
  },
  30_000,
);
