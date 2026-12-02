// Eye check of the Polymarket `fee` unit (registered F12), build plan step 0. FROZEN before any
// result was read. Reads only trade columns (no market, no outcome field).
//
// Takes a seeded spread of trade files, keeps SUMMARY rows (taker = one of the two exchange
// contracts, so `maker` is the order owner and the row is the owner's whole order) with fee > 0,
// stops at 100, and for each row computes the fee rate in basis points two ways:
//   A "fee in the asset the owner receives" (CTF exchange formula):
//       owner BUYS tokens (gives USDC):  fee is tokens,  bps = fee * p / (min(p,1-p) * tokens) * 1e4
//       owner SELLS tokens (gives tokens): fee is USDC,  bps = fee     / (min(p,1-p) * tokens) * 1e4
//   B "fee always in USDC":              bps = fee / (min(p,1-p) * tokens) * 1e4 for both sides
// where tokens and USDC are amounts/1e6 and p = usdc / tokens. The reading whose rates come out as
// whole numbers of basis points, the same on both sides, is the unit.
//
// Usage: node scripts/atlas/check-fee-unit.mjs [want=100]
import { readdirSync } from "node:fs";
import { POLY, readRows, rng } from "./archive-io.mjs";

const EXCHANGES = new Set(["0x4bfb41d5b3570defd03c39a9a4d8de6bd8b8982e", "0xc5d563a36ae78145c45a50134d48a1215220f80a"]);
const want = +(process.argv[2] ?? 100);
const dir = POLY + "trades/";
const files = readdirSync(dir).filter((f) => f.endsWith(".parquet")).sort((a, b) => +a.split("_")[1] - +b.split("_")[1]);
const R = rng(12);
const order = files.map((f, i) => [R(), i]).sort((a, b) => a[0] - b[0]).map((x) => files[x[1]]);
const cols = ["taker", "maker_asset_id", "taker_asset_id", "maker_amount", "taker_amount", "fee"];
const out = []; let filesRead = 0, summaryRows = 0, summaryWithFee = 0;
for (const f of order) {
  if (out.length >= want || filesRead >= 400) break;
  filesRead++;
  const rows = await readRows(dir + f, cols);
  const perFile = [];
  for (const [taker, mAsset, tAsset, mAmt, tAmt, fee] of rows) {
    if (!EXCHANGES.has(String(taker).toLowerCase())) continue;
    summaryRows++;
    const fe = Number(fee); if (!(fe > 0)) continue;
    summaryWithFee++;
    const buy = String(mAsset) === "0"; // owner gives USDC -> buys tokens
    const usdc = Number(buy ? mAmt : tAmt) / 1e6, tokens = Number(buy ? tAmt : mAmt) / 1e6;
    if (!(usdc > 0 && tokens > 0)) continue;
    const p = usdc / tokens, mn = Math.min(p, 1 - p);
    if (!(mn > 0)) continue;
    const feeU = fe / 1e6;
    const bpsA = buy ? (feeU * p) / (mn * tokens) * 1e4 : feeU / (mn * tokens) * 1e4;
    const bpsB = feeU / (mn * tokens) * 1e4;
    perFile.push({ file: f, side: buy ? "BUY" : "SELL", p: +p.toFixed(4), tokens: +tokens.toFixed(4), usdc: +usdc.toFixed(4), fee: feeU, bpsA: +bpsA.toFixed(3), bpsB: +bpsB.toFixed(3) });
  }
  // at most 5 rows from one file, so the 100 rows span many files and dates
  for (const r of perFile.slice(0, 5)) if (out.length < want) out.push(r);
}
// 'whole' = within 0.1 bps of a multiple of 10 bps (amounts carry 6 decimals, so a true round
// rate comes back within a few hundredths)
const round = (x) => Math.abs(x - Math.round(x / 10) * 10) <= 0.1;
const tally = (k) => {
  const byRate = {}; let whole = 0;
  for (const r of out) { const v = r[k]; if (round(v)) whole++; const key = `${r.side} ${Math.round(v)}`; byRate[key] = (byRate[key] ?? 0) + 1; }
  return { wholeBps: whole, of: out.length, bySideAndRoundedBps: byRate };
};
console.log(JSON.stringify({ filesRead, summaryRows, summaryWithFee, rows: out.length, A_feeInAssetReceived: tally("bpsA"), B_feeAlwaysUSDC: tally("bpsB") }, null, 1));
for (const r of out.slice(0, 30)) console.log(JSON.stringify(r));
