// audit21 (audit20's ranked list, Data 3): a manual pause keeps the answer that caused it. audit20 found the 06:07Z
// www.nasdaqtrader.com pause could not be judged from its own record (no body was stored; the clear at 18:31Z showed
// only "status 503"), and gave the halts reader a type and a 300-character sample. The same is done here for the
// other manual pauses written from an answer in hand: the news pipeline's feeds (kv news-sources-refusals), the event
// cards' feeds (bet-news-refusals) and Google News (outside/google-news.server.ts, kv google-news-state since weak48), so the next
// pause on any of them can be judged corpus-first from what the host sent. Pure.

/** Characters of the answer's text kept with a pause. */
export const SAMPLE_CHARS = 300;

/** The answer's content type and the start of its readable text (scripts, styles and tags taken out), for a pause record. Empty fields are left out. */
export function pauseSample(contentType: string | null | undefined, text: string | null | undefined): { type?: string; sample?: string } {
  const type = typeof contentType === "string" ? contentType.trim().slice(0, 80) : "";
  const sample = typeof text === "string" ? text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, SAMPLE_CHARS) : "";
  // source-watch.ts newestTime reads any string that starts like an ISO time as the pause's time: a body that begins
  // with one must not move it.
  const safe = /^\d{4}-\d{2}-\d{2}T/.test(sample) ? `text: ${sample}`.slice(0, SAMPLE_CHARS) : sample;
  return { ...(type ? { type } : {}), ...(safe ? { sample: safe } : {}) };
}
