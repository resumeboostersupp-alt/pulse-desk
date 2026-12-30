// strat1: the short block on a coin, commodity, currency, Treasury yield, Treasury future or bond fund page, "What people try here, and what we found". Names and
// counts come from the strategy table (found.ts, generated). A strategy that failed or was never tested points nowhere:
// the block says how far each was tested and nothing about where the price goes.
import type { MarketKind } from "../signals/asset-signal.ts";
import { SAME_CONTRACT } from "../signals/same-contract.ts";
import { isTreasuryYield } from "../yield-change.ts";
import { riseWords } from "../strat2/said.ts";
import { found } from "./found.ts";

/** size: held up, about how much it moves. The rest: how far it was tested. */
export type FoundState = "size" | "fair" | "fragile" | "unfair" | "live" | "notrun" | "none";
export type Found = readonly [name: string, state: FoundState];
export type FoundPage = keyof typeof found;

export const STATE_SAID: Record<FoundState, string> = {
  size: "Held up, but only for how much it moves",
  fair: "Fair test: did not pass",
  fragile: "Looked good on past prices, not proven",
  unfair: "Tested, but the test was not good enough to tell",
  live: "Being checked on new days",
  notrun: "Not tested yet",
  none: "Not tested yet",
};
const WHAT: Record<FoundPage, string> = { coins: "coins", energy: "oil, gas and fuels", metals: "metals and farm goods", currencies: "currencies", bonds: "bonds" };
const ENERGY = new Set(["CL=F", "BZ=F", "NG=F", "HO=F", "RB=F"]);
const METALS = new Set("GC SI PL PA HG ZC ZW KE ZS ZL ZM ZO ZR KC CC CT SB OJ LBR LE GF HE".split(" ").map((x) => `${x}=F`));

/** US funds that hold bonds and nothing else, by symbol: Treasuries, company bonds, the whole US market, inflation bonds. */
const BOND_FUNDS = new Set("BIL SHV SGOV SHY VGSH SCHO IEI VGIT SCHR IEF TLH TLT VGLT SPTL EDV ZROZ GOVT AGG BND SCHZ BSV BIV BLV LQD VCSH VCIT VCLT HYG JNK TIP SCHP VTIP STIP MUB EMB".split(" "));
/** Futures on Treasury bonds and notes. Futures on short rates (SR3, ZQ) are not bonds and have no table. */
const BOND_FUTURES = new Set("ZT ZF ZN TN ZB UB".split(" ").map((x) => `${x}=F`));
/** The table a page belongs to, or null: a stock, another fund or an index. */
export function foundPageOf(kind: MarketKind, id: string): FoundPage | null {
  if (kind === "crypto") return "coins";
  if (kind === "fx") return "currencies";
  if (isTreasuryYield(id.trim()) || (kind === "equity" && BOND_FUNDS.has(id.trim().toUpperCase()))) return "bonds";
  if (kind !== "futures") return null;
  const s = SAME_CONTRACT[id.trim().toUpperCase()] ?? id.trim().toUpperCase();
  return ENERGY.has(s) ? "energy" : METALS.has(s) ? "metals" : BOND_FUTURES.has(s) ? "bonds" : null;
}

export type FoundBlock = { title: string; summary: string; rows: ReadonlyArray<{ name: string; said: string }>; more?: string };
const kinds = (n: number) => `${n} ${n === 1 ? "kind" : "kinds"}`;
export function foundBlock(page: FoundPage, rows: readonly Found[] = found[page]): FoundBlock {
  const n = (...s: FoundState[]) => rows.filter((r) => s.includes(r[1])).length, fair = n("fair"), not = n("none", "notrun"), rest = rows.length - fair - not;
  return {
    title: `What people try on ${WHAT[page]}, and what we found`,
    summary: `We looked at ${kinds(rows.length)} of strategy. None is proven to make money after costs. ${[fair ? `${fair} had a fair test and did not pass` : "", rest ? `${rest} we cannot tell yet` : "", not ? `${not} we have not tested` : ""].filter(Boolean).join(", ")}.`,
    rows: rows.map(([name, state]) => ({ name, said: STATE_SAID[state] })),
    ...(page === "bonds" ? { more: riseWords() } : {}),
  };
}
