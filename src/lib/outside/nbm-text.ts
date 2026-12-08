// National Blend of Models station text bulletins (NBS), from NOAA's open-data copy on AWS (sources round 3,
// 2026-12-08). NOMADS answered this machine with empty bodies, so the copy in the public bucket noaa-nbm-grib2-pds is
// read over plain HTTPS, anonymously (no AWS account, no credentials):
//   list:  https://noaa-nbm-grib2-pds.s3.amazonaws.com/?list-type=2&prefix=blend.YYYYMMDD/HH/text/blend_nbstx
//   read:  https://noaa-nbm-grib2-pds.s3.amazonaws.com/blend.YYYYMMDD/HH/text/blend_nbstx.tHHz  with a Range header
// Each bulletin is ~30 MB for ~9,000 stations in ASCII order of station id, so the site never downloads it whole: it
// finds a station's block by a binary search of small byte ranges (6 KB each), keeps the block's offset, and in later
// cycles reads one small range around the kept offset. Per station the bulletin gives TXN (the daytime high at the
// 00 UTC column and the overnight low at the 12 UTC column, °F) and XND (the blend's standard deviation of TXN, °F).
// NOAA data, free for any use. Context only, in no score.

export const NBM_BUCKET = "https://noaa-nbm-grib2-pds.s3.amazonaws.com";
export const NBM_PAGE = "https://registry.opendata.aws/noaa-nbm/";
export const NBM_WINDOW = 6000;
const HOUR = 3600_000;

export const nbmListUrl = (day: string, hour: string) => `${NBM_BUCKET}/?list-type=2&prefix=${encodeURIComponent(`blend.${day}/${hour}/text/blend_nbstx`)}`;
export const nbmFileUrl = (key: string) => `${NBM_BUCKET}/${key}`;

/** The bulletin key and size from a bucket listing, or null. Pure. */
export function parseNbmList(xml: string): { key: string; size: number } | null {
  const m = /<Key>(blend\.\d{8}\/\d{2}\/text\/blend_nbstx\.t\d{2}z)<\/Key>[\s\S]*?<Size>(\d+)<\/Size>/.exec(xml ?? "");
  if (!m) return null;
  const size = Number(m[2]);
  return size > 100_000 ? { key: m[1], size } : null;
}

/** Cycles to try, newest first: the last `n` hours, starting two hours back (a cycle's text lands about 75 minutes on). Pure. */
export function candidateCycles(now: number, n = 4): Array<{ day: string; hour: string }> {
  const out: Array<{ day: string; hour: string }> = [];
  for (let i = 2; i < 2 + n; i++) {
    const d = new Date(now - i * HOUR);
    out.push({ day: d.toISOString().slice(0, 10).replace(/-/g, ""), hour: String(d.getUTCHours()).padStart(2, "0") });
  }
  return out;
}

const HEADER = /^ ?(\S+)\s+NBM\s+NBS GUIDANCE\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2})00 UTC/;

/** The station headers in a chunk of text with their character offsets. Bytes and characters agree: the file is ASCII. Pure. */
export function headersIn(chunk: string): Array<{ id: string; at: number }> {
  const out: Array<{ id: string; at: number }> = [];
  let pos = 0;
  for (const line of chunk.split("\n")) {
    const m = HEADER.exec(line);
    // A header cut off at the chunk's start is not trusted.
    if (m && pos > 0) out.push({ id: m[1], at: pos });
    else if (m && pos === 0 && line.startsWith(" ")) out.push({ id: m[1], at: 0 });
    pos += line.length + 1;
  }
  return out;
}

export type Probe = { at: number; id: string };

/**
 * The next byte range to read to find `target`, from what earlier probes saw (each probe: the first header found at or
 * after a read's start). Returns { found } when a probe already sits on the target. Pure; station ids compare as ASCII.
 */
export function nextRange(target: string, probes: readonly Probe[], size: number): { found: number } | { from: number; to: number } {
  const hit = probes.find((p) => p.id === target);
  if (hit) return { found: hit.at };
  let lo = 0;
  let hi = size;
  for (const p of probes) {
    if (p.id < target && p.at >= lo) lo = p.at + 1;
    if (p.id > target && p.at < hi) hi = p.at;
  }
  if (hi - lo <= NBM_WINDOW * 2) return { from: Math.max(0, lo - 200), to: Math.min(size - 1, hi + 200) };
  const mid = Math.floor((lo + hi) / 2);
  return { from: mid, to: Math.min(size - 1, mid + NBM_WINDOW) };
}

export type NbmTemp = { kind: "high" | "low"; /** Local date the figure is for (the US station's day). */ date: string; f: number; sd: number | null; validAt: string };
export type NbmStation = { id: string; cycle: string; temps: NbmTemp[] };

/** One station's block: its TXN and XND values by forecast hour. Missing values stay out (never zero). Pure. */
export function parseNbsBlock(block: string, id: string): NbmStation | null {
  const lines = block.split("\n");
  const h = lines.findIndex((l) => {
    const m = HEADER.exec(l);
    return m != null && m[1] === id;
  });
  if (h < 0) return null;
  const m = HEADER.exec(lines[h])!;
  const cycleMs = Date.UTC(Number(m[4]), Number(m[2]) - 1, Number(m[3]), Number(m[5]));
  const body: string[] = [];
  for (let i = h + 1; i < lines.length && !HEADER.test(lines[i]); i++) body.push(lines[i]);
  const fhr = body.find((l) => /^ FHR /.test(l));
  const txn = body.find((l) => /^ TXN /.test(l));
  const xnd = body.find((l) => /^ XND /.test(l));
  if (!fhr || !txn) return null;
  const cols: Array<{ end: number; hour: number }> = [];
  const re = /\d+/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(fhr))) cols.push({ end: t.index + t[0].length, hour: Number(t[0]) });
  const cell = (line: string | undefined, end: number) => {
    if (!line) return null;
    const s = line.slice(end - 3, end).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return Number(s);
  };
  const temps: NbmTemp[] = [];
  for (const c of cols) {
    const f = cell(txn, c.end);
    if (f == null || f < -80 || f > 140) continue;
    const valid = cycleMs + c.hour * HOUR;
    const vh = new Date(valid).getUTCHours();
    if (vh !== 0 && vh !== 12) continue;
    // 00 UTC closes the US daytime of the day before (UTC); 12 UTC closes the night ending that morning.
    const date = new Date(vh === 0 ? valid - HOUR : valid).toISOString().slice(0, 10);
    const sd = cell(xnd, c.end);
    temps.push({ kind: vh === 0 ? "high" : "low", date, f, sd: sd != null && sd >= 0 ? sd : null, validAt: new Date(valid).toISOString() });
  }
  return temps.length ? { id, cycle: new Date(cycleMs).toISOString(), temps } : null;
}

/** The blend's figure for a temperature question's station, kind and date, or null. Pure. */
export const nbmFor = (s: NbmStation | null | undefined, kind: "high" | "low", date: string) => s?.temps.find((t) => t.kind === kind && t.date === date) ?? null;
