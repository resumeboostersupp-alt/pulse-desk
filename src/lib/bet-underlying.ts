// The market a prediction-market question is about, when its title names one plainly, so the question's row can show
// that market's price from the shared stream (stream-client.ts) beside the crowd's chance. Display only: nothing here
// feeds a pick, a score or a registered test. A title that names no listed market, or names one only in passing
// ("Golden State", "oil change"), maps to nothing. Tested in bet-underlying.test.ts.

import type { PriceKind } from "./feed-freshness.ts";

export type Underlying = { id: string; kind: PriceKind; label: string };

const RULES: ReadonlyArray<{ test: RegExp; u: Underlying }> = [
  { test: /\b(bitcoin|btc)\b/i, u: { id: "BTC-USD", kind: "crypto", label: "Bitcoin" } },
  { test: /\b(ethereum|ether|eth)\b/i, u: { id: "ETH-USD", kind: "crypto", label: "Ether" } },
  { test: /\bsolana\b/i, u: { id: "SOL-USD", kind: "crypto", label: "Solana" } },
  { test: /\bxrp\b/i, u: { id: "XRP-USD", kind: "crypto", label: "XRP" } },
  { test: /\b(dogecoin|doge)\b/i, u: { id: "DOGE-USD", kind: "crypto", label: "Dogecoin" } },
  { test: /\bs&p ?500\b|\bs&p\b/i, u: { id: "^GSPC", kind: "equity", label: "S&P 500" } },
  { test: /\bnasdaq[- ]?100\b|\bndx\b/i, u: { id: "^NDX", kind: "equity", label: "Nasdaq-100" } },
  { test: /\bdow jones\b|\bthe dow\b|\bdjia\b/i, u: { id: "^DJI", kind: "equity", label: "Dow" } },
  { test: /\bgold\b.*(\$|price|ounce|\boz\b|settle|close)|(\$|price of)\s*gold\b/i, u: { id: "GC=F", kind: "futures", label: "Gold futures" } },
  { test: /\b(wti|crude oil|crude)\b/i, u: { id: "CL=F", kind: "futures", label: "WTI crude futures" } },
  { test: /\beur\s*\/?\s*usd\b/i, u: { id: "EURUSD=X", kind: "fx", label: "EUR/USD" } },
  { test: /\busd\s*\/?\s*jpy\b/i, u: { id: "JPY=X", kind: "fx", label: "USD/JPY" } },
];

/** The first listed market the title names, or null. */
export function betUnderlying(title: string | null | undefined): Underlying | null {
  if (!title) return null;
  for (const r of RULES) if (r.test.test(title)) return r.u;
  return null;
}
