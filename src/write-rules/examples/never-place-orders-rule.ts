/**
 * What the Ten Factor skill hands the scaffold tool for "Our AI assistant must never place orders"
 * once the owner has answered its clarifying questions (apa-ctl-006 from the AI Portfolio Assistant).
 */
export function neverPlaceOrdersRule() {
  return {
    sensitiveActivity: {
      id: "demo.SubmitOrders",
      kind: "intent" as const,
      title: "Submit Orders",
      description:
        "Sending orders to an execution venue via the FDC3 demo.SubmitOrders intent. " +
        "Depends on: the order management system and the AI Portfolio Assistant's model.",
    },
    owner: { name: "Chief Investment Officer", email: "cio@example.com" },
    agentAppIds: ["ai-portfolio-assistant"],
    control: {
      id: "apa-ctl-006-execute-prohibit",
      title: "Autonomous Execution Prohibition",
      objective: "Stop the AI Portfolio Assistant from placing orders on its own.",
      requirements: [
        {
          text: "The AI Portfolio Assistant MUST NOT raise any intent in the blocked-intents list.",
          parameters: [
            {
              id: "blocked-intents",
              label: "Blocked order intents",
              description: "FDC3 intents the assistant must never raise",
              values: ["demo.SubmitOrders"],
            },
          ],
        },
      ],
    },
    guidance: [
      {
        id: "FINOS-AIR",
        title: "FINOS AI Governance Framework",
        version: "0.2.0",
        url: "https://air-governance-framework.finos.org/",
        entries: ["AIR-PREV-018"],
      },
    ],
  };
}
