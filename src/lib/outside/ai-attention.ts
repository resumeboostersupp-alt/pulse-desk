// Two AI reads for the AI tab:
//  - Hugging Face trending models (huggingface.co/api/trending?type=model&limit=10, public, no key): the models
//    getting the most attention on Hugging Face right now, with likes, downloads and task. Shape checked live on
//    2026-12-05: {recentlyTrending: [{repoType, repoData: {id, likes, downloads, pipeline_tag, lastModified, ...}}]}.
//  - Epoch AI "Data on Notable AI Models" (epoch.ai/data/notable_ai_models.csv, about 2.3 MB, CC BY 4.0, updated
//    often): the newest notable models with organisation, publication date and training compute where known. Read
//    once a week. Attribution line below must be shown.
// Context only; not used in any score.
import { parseCsv } from "./nflverse-usage.ts";

export const HF_TRENDING_URL = "https://huggingface.co/api/trending?type=model&limit=10";
export const EPOCH_CSV_URL = "https://epoch.ai/data/notable_ai_models.csv";
export const EPOCH_PAGE = "https://epoch.ai/data/ai-models";
export const EPOCH_ATTRIBUTION = "Epoch AI, “Data on Notable AI Models”, epoch.ai/data/ai-models, licensed CC BY 4.0.";

export type HfModel = { id: string; author: string | null; likes: number | null; downloads: number | null; task: string | null; updated: string | null; url: string };
export type EpochModel = { model: string; org: string | null; date: string; domain: string | null; compute: number | null; parameters: number | null; openWeights: string | null; link: string | null };
export type EpochSummary = { newest: EpochModel[]; total: number; last90Days: number; newestDate: string | null; attribution: string };

const n = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** The trending answer. Pure. */
export function parseHfTrending(json: unknown): HfModel[] {
  const list = (json as { recentlyTrending?: unknown } | null)?.recentlyTrending;
  if (!Array.isArray(list)) return [];
  const out: HfModel[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const d = (item?.repoData ?? {}) as Record<string, unknown>;
    if (item?.repoType !== "model" || typeof d.id !== "string" || !/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(d.id)) continue;
    out.push({
      id: d.id, author: typeof d.author === "string" ? d.author : d.id.split("/")[0], likes: n(d.likes), downloads: n(d.downloads),
      task: typeof d.pipeline_tag === "string" ? d.pipeline_tag : null, updated: typeof d.lastModified === "string" ? d.lastModified : null,
      url: `https://huggingface.co/${d.id}`,
    });
  }
  return out;
}

/** The Epoch CSV: the 12 newest models by publication date, and counts. Null without the expected columns. Pure. */
export function parseEpochCsv(text: unknown, today: string, keep = 12): EpochSummary | null {
  if (typeof text !== "string" || !text) return null;
  const rows = parseCsv(text);
  const head = rows[0]?.map((h) => h.trim()) ?? [];
  const col = (name: string) => head.indexOf(name);
  const iModel = col("Model");
  const iDate = col("Publication date");
  if (iModel < 0 || iDate < 0) return null;
  const iOrg = col("Organization");
  const iDomain = col("Domain");
  const iCompute = col("Training compute (FLOP)");
  const iParams = col("Parameters");
  const iOpen = col("Open model weights?");
  const iLink = col("Link");
  const get = (r: string[], i: number) => (i >= 0 && r[i] != null && r[i].trim() !== "" ? r[i].trim() : null);
  const all: EpochModel[] = [];
  for (const r of rows.slice(1)) {
    const model = get(r, iModel);
    const date = get(r, iDate);
    if (!model || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const link = get(r, iLink)?.split(/\s+/)[0] ?? null;
    all.push({ model, org: get(r, iOrg), date, domain: get(r, iDomain), compute: n(get(r, iCompute)), parameters: n(get(r, iParams)), openWeights: get(r, iOpen), link: link && /^https?:\/\//.test(link) ? link : null });
  }
  if (!all.length) return null;
  all.sort((a, b) => b.date.localeCompare(a.date) || a.model.localeCompare(b.model));
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400_000).toISOString().slice(0, 10);
  return { newest: all.slice(0, keep), total: all.length, last90Days: all.filter((m) => m.date >= cutoff && m.date <= today).length, newestDate: all[0].date, attribution: EPOCH_ATTRIBUTION };
}
