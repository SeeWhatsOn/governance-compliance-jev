// Kept apart from `decide.ts`, which uses Bun, so the Sail extension core can import the values.

/** Every outcome a decision can have, mildest first. */
export const outcomes = ["Allow", "Review", "Block"] as const;

/** What a decision tells the middleware to do with the action. */
export type Outcome = (typeof outcomes)[number];
