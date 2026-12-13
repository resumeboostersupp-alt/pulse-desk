// sentiment-core: the shared, pure reading of headlines for every part of the site (sentiment3, 2026-12-12).
// Nothing in this folder imports from outside it. The market pages use it through src/lib/sentiment3.ts; the bet
// cards through src/lib/bet-media/sentiment-port.ts; the catalysts readers import text, cues and analyst-action.
export * from "./text.ts";
export * from "./cues.ts";
export * from "./outlets.ts";
export * from "./relevance.ts";
export * from "./stance.ts";
export * from "./topics.ts";
export * from "./analyst-action.ts";
export * from "./aggregate.ts";
export * from "./evaluate.ts";
export * from "./measured.ts";
