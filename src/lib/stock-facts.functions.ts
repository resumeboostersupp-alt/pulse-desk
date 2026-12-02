import { createServerFn } from "@tanstack/react-start";

/**
 * Everything the site has on record about a stock from its outside sources, in plain sentences, so every page that
 * shows a prediction about a stock can show the same facts beside it: trading halts (Nasdaq Trader), shares sold
 * short (FINRA), analysts' forecast changes and insiders' trades (Nasdaq), and the move the options market prices in
 * (Alpaca or Cboe). Read from the site's own store only: this never asks an outside source. None of these facts is
 * used by any rule or ranking; a field is null when nothing is stored for that stock.
 */
export type StockFacts = { halt: string | null; shortInterest: string | null; analystInsider: string | null; options: string | null; /** Which of this site's own lists name the stock. Shown on the stock's own page only. */ lists?: string | null };

const SYMBOL = /^[A-Z]{1,5}([.-][A-Z])?$/;

export const loadStockFacts = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({
    symbols: [...new Set((Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s ?? "").trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, 120),
  }))
  .handler(async ({ data }): Promise<Record<string, StockFacts>> => {
    const symbols = data.symbols;
    const out: Record<string, StockFacts> = Object.fromEntries(symbols.map((s) => [s, { halt: null, shortInterest: null, analystInsider: null, options: null }]));
    if (!symbols.length) return out;
    const safe = async <T,>(job: () => Promise<T>): Promise<T | null> => {
      try {
        return await job();
      } catch {
        return null;
      }
    };
    const [halts, short, analyst, board, lists] = await Promise.all([
      safe(async () => (await import("@/lib/halts.server")).notesFor(symbols)),
      safe(async () => (await import("@/lib/short-interest.server")).notesFor(symbols)),
      safe(async () => (await import("@/lib/analyst-insider.server")).notesFor(symbols)),
      safe(async () => (await import("@/lib/options-activity.server")).loadOptionsBoard()),
      safe(async () => (await import("@/lib/stock-lists.server")).listNotesFor(symbols)),
    ]);
    const { optionsSentence } = await import("@/lib/stock-facts");
    for (const s of symbols) {
      const chain = board?.chains.find((c) => c.symbol.toUpperCase() === s) ?? null;
      out[s] = { halt: halts?.[s] ?? null, shortInterest: short?.[s] || null, analystInsider: analyst?.[s] ?? null, options: chain ? optionsSentence(chain) : null, lists: lists?.[s] ?? null };
    }
    return out;
  });
