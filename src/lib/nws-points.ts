// The Weather Service's point lookup (api.weather.gov/points/{lat},{lon}) kept in memory (apiaudit 2026-12-08). The
// lookup maps a place to its forecast office and grid, which does not change (fetch-memo.ts says the same), yet the
// desk's context card, the climate and rain cards and the weather forward record asked it before every forecast
// read. Each caller keeps its own request (headers, timeout, refusal handling) as `read`; only a good answer is kept,
// 24 hours, and callers asking at once share one request. A throw or a null is passed on and not kept.

export type PointProps = { forecast?: string; forecastGridData?: string; [k: string]: unknown };

const KEEP_MS = 24 * 3600_000;
const kept = new Map<string, { at: number; props: PointProps }>();
const asking = new Map<string, Promise<PointProps | null>>();

export const pointUrl = (lat: number, lon: number) => `https://api.weather.gov/points/${lat},${lon}`;

export async function keptPoint(lat: number, lon: number, read: (url: string) => Promise<PointProps | null>, now: number = Date.now()): Promise<PointProps | null> {
  const url = pointUrl(lat, lon);
  const have = kept.get(url);
  if (have && now - have.at < KEEP_MS) return have.props;
  const inflight = asking.get(url);
  if (inflight) return inflight;
  const p = read(url).then((props) => {
    if (props && (typeof props.forecast === "string" || typeof props.forecastGridData === "string")) kept.set(url, { at: now, props });
    return props;
  });
  asking.set(url, p);
  try {
    return await p;
  } finally {
    asking.delete(url);
  }
}

/** For tests: forget the kept lookups. */
export function resetPoints(): void {
  kept.clear();
  asking.clear();
}
