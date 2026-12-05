// OpenFIGI ticker mapping (POST api.openfigi.com/v3/mapping, no key). A library helper only, not shown on a page:
// it turns tickers into FIGIs (Bloomberg's open, permanent security ids, public domain) with the security type and
// name, so renamed or delisted tickers can be kept joined. Without a key OpenFIGI allows 25 requests a minute with
// up to 10 tickers per request; this helper sends at most 10 per request and waits 2.5 seconds between requests.
// A 429 (or 403/418/451) stops the whole run at once and the remaining tickers are returned unmapped; the helper
// never retries. Shape checked live on 2026-12-05: [{data:[{figi, name, ticker, exchCode, compositeFIGI,
// securityType, marketSector, shareClassFIGI, ...}]} | {warning: "No identifier found."}], one entry per job.

export const OPENFIGI_URL = "https://api.openfigi.com/v3/mapping";
export const OPENFIGI_BATCH = 10;
export const OPENFIGI_GAP_MS = 2500;

export type Figi = { ticker: string; figi: string; compositeFigi: string | null; shareClassFigi: string | null; name: string | null; securityType: string | null; marketSector: string | null; exchCode: string | null };
export type FigiResult = { mapped: Map<string, Figi>; missing: string[]; stopped: number | null };

/** One mapping answer, aligned with the tickers asked, to ticker -> first match. Pure. */
export function parseFigiAnswer(tickers: string[], json: unknown): Map<string, Figi> {
  const out = new Map<string, Figi>();
  if (!Array.isArray(json)) return out;
  json.forEach((job, i) => {
    const t = tickers[i];
    const d = (job as { data?: unknown } | null)?.data;
    if (!t || !Array.isArray(d) || !d.length) return;
    const m = d[0] as Record<string, unknown>;
    const s = (x: unknown) => (typeof x === "string" && x ? x : null);
    if (!s(m.figi)) return;
    out.set(t, { ticker: t, figi: m.figi as string, compositeFigi: s(m.compositeFIGI), shareClassFigi: s(m.shareClassFIGI), name: s(m.name), securityType: s(m.securityType), marketSector: s(m.marketSector), exchCode: s(m.exchCode) });
  });
  return out;
}

export type FigiDeps = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; exchCode?: string };

/** Map US tickers to FIGIs, 10 per request, paced for the key-less limit. */
export async function mapTickers(input: string[], deps: FigiDeps = {}): Promise<FigiResult> {
  const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const tickers = [...new Set(input.map((t) => String(t ?? "").trim().toUpperCase()).filter((t) => /^[A-Z0-9.\-/]{1,12}$/.test(t)))];
  const mapped = new Map<string, Figi>();
  let stopped: number | null = null;
  for (let i = 0; i < tickers.length; i += OPENFIGI_BATCH) {
    if (i > 0) await sleep(OPENFIGI_GAP_MS);
    const batch = tickers.slice(i, i + OPENFIGI_BATCH);
    let res: Response;
    try {
      res = await fetchImpl(OPENFIGI_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" },
        body: JSON.stringify(batch.map((t) => ({ idType: "TICKER", idValue: t, exchCode: deps.exchCode ?? "US" }))),
        signal: AbortSignal.timeout(9000),
      });
    } catch {
      continue;
    }
    if ([403, 418, 429, 451].includes(res.status)) {
      stopped = res.status;
      break;
    }
    if (res.status !== 200) continue;
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    for (const [k, v] of parseFigiAnswer(batch, json)) mapped.set(k, v);
  }
  return { mapped, missing: tickers.filter((t) => !mapped.has(t)), stopped };
}
