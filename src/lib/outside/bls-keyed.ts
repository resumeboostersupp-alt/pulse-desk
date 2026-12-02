// The BLS public data API with a registration key (v2), for bls.ts to call instead of the key-less v1 request.
//
// KEY: BLS_API_KEY, from https://data.bls.gov/registrationEngine/. With it set, `blsFetch` sends one v2 request; with
// none set it sends exactly the v1 request bls.ts sends today, so bls.ts behaves as before until a key is added.
//
// Why: per the BLS API FAQ (https://www.bls.gov/developers/api_faqs.htm), v1 allows 25 queries a day, 25 series a
// query and 10 years; v2 (registered) allows 500 queries a day, 50 series, 20 years, and net and percent changes; both
// allow 50 requests in 10 seconds. "Users must renew registration ... at least once a year."
//
// How the key travels (https://www.bls.gov/developers/api_signature_v2.htm): v2 takes it in a JSON POST body as
// "registrationkey" (Content-Type application/json), so it is in no URL. The body is built here and handed to fetch
// only; this module returns the Response, never the key. With no startyear/endyear v2 returns about the latest three
// years, as v1 does, and the response shape is the same as v1's: { status: "REQUEST_SUCCEEDED", responseTime,
// message: [], Results: { series: [{ seriesID, data: [{ year, period, periodName, latest?, value, footnotes }] }] } },
// so bls.ts's parseBlsResponse reads it unchanged.
//
// THE ONE-LINE CHANGE IN bls.ts (not made here; another file owns it): in fetchBlsSeries replace
//   const res = await fetch(API + encodeURIComponent(seriesId), { headers: {...}, signal: AbortSignal.timeout(8000) });
// with
//   const res = await blsFetch(seriesId);
// and add `import { blsFetch } from "./bls-keyed.ts";` at the top.

import { envKey } from "./env-key.ts";

export const ENV = "BLS_API_KEY";
export const V1 = "https://api.bls.gov/publicAPI/v1/timeseries/data/";
export const V2 = "https://api.bls.gov/publicAPI/v2/timeseries/data/";

/** Whether a v2 key is configured (for a status page). Says nothing about the key itself. */
export function blsKeyed(): boolean {
  return envKey(ENV) != null;
}

/**
 * One BLS series request: v2 POST with the key when BLS_API_KEY is set, else the key-less v1 GET. Returns the fetch
 * Response for the caller to check and parse; rejects as fetch does (callers already catch).
 */
export async function blsFetch(seriesId: string, fetcher: typeof fetch = fetch, timeoutMs = 8000): Promise<Response> {
  const key = envKey(ENV);
  if (!key) {
    return fetcher(V1 + encodeURIComponent(seriesId), {
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  return fetcher(V2, {
    method: "POST",
    headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ seriesid: [seriesId], registrationkey: key }),
    signal: AbortSignal.timeout(timeoutMs),
  });
}
