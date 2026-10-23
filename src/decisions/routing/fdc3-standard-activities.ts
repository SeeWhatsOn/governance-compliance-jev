// FDC3 2.2 standard intents and context types (from @finos/fdc3-standard 2.2.3 `StandardIntent` and
// the `type` consts of @finos/fdc3-context's schemas). The router treats these as known: the FDC3
// standard defines them. Custom ones (`demo.*`) are known only when a live control's Gemara names them.

/** FDC3 2.2 standard intent names. */
export const fdc3StandardIntents: ReadonlySet<string> = new Set([
  "CreateInteraction",
  "CreateOrUpdateProfile",
  "SendChatMessage",
  "StartCall",
  "StartChat",
  "StartEmail",
  "ViewAnalysis",
  "ViewChat",
  "ViewChart",
  "ViewContact",
  "ViewHoldings",
  "ViewInstrument",
  "ViewInteractions",
  "ViewMessages",
  "ViewNews",
  "ViewOrders",
  "ViewProfile",
  "ViewQuote",
  "ViewResearch",
]);

/** FDC3 2.2 standard context types. */
export const fdc3StandardContextTypes: ReadonlySet<string> = new Set([
  "fdc3.action",
  "fdc3.chart",
  "fdc3.chat.initSettings",
  "fdc3.chat.message",
  "fdc3.chat.room",
  "fdc3.chat.searchCriteria",
  "fdc3.contact",
  "fdc3.contactList",
  "fdc3.country",
  "fdc3.currency",
  "fdc3.email",
  "fdc3.fileAttachment",
  "fdc3.instrument",
  "fdc3.instrumentList",
  "fdc3.interaction",
  "fdc3.message",
  "fdc3.nothing",
  "fdc3.order",
  "fdc3.orderList",
  "fdc3.organization",
  "fdc3.portfolio",
  "fdc3.position",
  "fdc3.product",
  "fdc3.timeRange",
  "fdc3.trade",
  "fdc3.tradeList",
  "fdc3.transactionResult",
  "fdc3.valuation",
]);
