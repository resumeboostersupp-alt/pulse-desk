// tabs8 (2026-12-19): a mini or micro futures contract settles at the same price as its full-size contract on the
// same index or commodity, so its daily closes, and with them the indicator rule's reading, are the full-size
// contract's. The stored readings cover only the full-size contracts; the Futures lists showed "–" for the rest
// (MES=F, MNQ=F, MGC=F, MCL=F and others beside a read ES=F, NQ=F, GC=F, CL=F). Pure; tested in same-contract.test.ts.

/** Smaller contract -> the full-size contract whose reading it carries. Only exact same-underlying pairs. */
export const SAME_CONTRACT: Readonly<Record<string, string>> = {
  "MES=F": "ES=F", // Micro E-mini S&P 500
  "MNQ=F": "NQ=F", // Micro E-mini Nasdaq-100
  "MYM=F": "YM=F", // Micro E-mini Dow
  "M2K=F": "RTY=F", // Micro E-mini Russell 2000
  "MCL=F": "CL=F", // Micro WTI crude
  "QM=F": "CL=F", // E-mini crude
  "QG=F": "NG=F", // E-mini natural gas
  "MGC=F": "GC=F", // Micro gold
  "SIL=F": "SI=F", // Micro silver
  "SIC=F": "SI=F", // 100-ounce silver
  "MHG=F": "HG=F", // Micro copper
  "E7=F": "6E=F", // E-mini euro
  "J7=F": "6J=F", // E-mini yen
  "MBT=F": "BTC=F", // Micro bitcoin (CME)
  "MET=F": "ETH=F", // Micro ether (CME)
};

/** Fills each smaller contract that has no reading of its own from its full-size contract's, saying so. */
export function withSameContracts<C extends { why: string | null }>(cells: Map<string, C>): Map<string, C> {
  for (const [small, full] of Object.entries(SAME_CONTRACT)) {
    if (cells.has(small)) continue;
    const c = cells.get(full);
    if (c) cells.set(small, { ...c, why: `Read on ${full}, the full-size contract on the same underlying (same settlement price)${c.why ? `: ${c.why}` : "."}` });
  }
  return cells;
}
