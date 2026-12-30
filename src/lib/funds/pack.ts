// fund1: a report's positions in few bytes. Sorted by the store's own stock number; column after column, each number in as
// few bytes as it needs, then deflated. One table row a report and quarter instead of three million rows a quarter. Pure.
import { deflateRawSync, inflateRawSync } from "node:zlib";

/** s: the store's stock number; pc: 0 shares, 1 puts, 2 calls; sh: shares; val: dollars, null when the unit is not clear; how: 1 sole, 2 defined, 4 other; odd: its price is far off everybody else's. */
export type Held = { s: number; pc: 0 | 1 | 2; sh: number; val: number | null; how: number; odd: boolean };
const put = (out: number[], n: number) => { let v = n; while (v >= 128) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); };
/** Money is kept in steps of a thousand dollars; 0 stands for unknown, 1 for under a thousand. */
const moneyOut = (v: number | null) => (v == null ? 0 : Math.round(v / 1000) + 1), moneyIn = (n: number) => (n === 0 ? null : (n - 1) * 1000);
export function packHeld(rows: readonly Held[]): Buffer {
  const l = [...rows].sort((a, b) => a.s - b.s || a.pc - b.pc), cols: number[][] = [[], [], [], []];
  let last = 0;
  for (const r of l) {
    put(cols[0], r.s - last); last = r.s;
    cols[1].push(r.pc | (r.how << 2) | (r.odd ? 32 : 0));
    put(cols[2], Math.round(r.sh)); put(cols[3], moneyOut(r.val));
  }
  const head: number[] = [1]; put(head, l.length);
  return deflateRawSync(Buffer.from(head.concat(...cols)), { level: 9 });
}
export function unpackHeld(body: Uint8Array): Held[] {
  const b = inflateRawSync(body);
  let at = 1;
  const get = () => { let v = 0, m = 1; for (;;) { const c = b[at++]; if (c === undefined) throw new Error("cut short"); v += (c & 127) * m; if (c < 128) return v; m *= 128; } };
  if (b[0] !== 1) throw new Error("another version");
  const n = get(), s: number[] = [], f: number[] = [], sh: number[] = [], out: Held[] = [];
  for (let i = 0, last = 0; i < n; i++) s.push((last += get()));
  for (let i = 0; i < n; i++) f.push(b[at++]);
  for (let i = 0; i < n; i++) sh.push(get());
  for (let i = 0; i < n; i++) out.push({ s: s[i], pc: (f[i] & 3) as 0 | 1 | 2, sh: sh[i], val: moneyIn(get()), how: (f[i] >> 2) & 7, odd: (f[i] & 32) > 0 });
  return out;
}
