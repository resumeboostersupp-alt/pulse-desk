// Loaders for the AI tab's attention panel: Hugging Face trending models (hourly) and Epoch AI's notable-models
// list (weekly; the CSV is about 2.3 MB, so only the newest rows and counts are kept in kv).
// Context only; not used in any score.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { EPOCH_CSV_URL, HF_TRENDING_URL, parseEpochCsv, parseHfTrending, type EpochSummary, type HfModel } from "./outside/ai-attention.ts";

export function loadHfTrending(deps: FeedDeps = {}): Promise<FeedView<HfModel[]>> {
  return loadFeed<HfModel[]>({
    key: "feed:hf-trending", source: "Hugging Face", refreshMs: 60 * 60_000,
    read: async (get) => {
      const list = parseHfTrending(await get(HF_TRENDING_URL));
      return list.length ? list : null;
    },
  }, deps);
}

export function loadEpochModels(deps: FeedDeps = {}): Promise<FeedView<EpochSummary>> {
  const today = new Date(deps.now ?? Date.now()).toISOString().slice(0, 10);
  return loadFeed<EpochSummary>({
    key: "feed:epoch-models", source: "Epoch AI", refreshMs: 7 * 86400_000, budgetMs: 14_000, timeoutMs: 13_000,
    read: async (get) => parseEpochCsv(await get(EPOCH_CSV_URL, { as: "text" }), today),
  }, deps);
}

export type AiAttention = { trending: FeedView<HfModel[]>; epoch: FeedView<EpochSummary> };

export async function loadAiAttention(deps: FeedDeps = {}): Promise<AiAttention> {
  const [trending, epoch] = await Promise.all([safeFeed(loadHfTrending(deps), "Hugging Face"), safeFeed(loadEpochModels(deps), "Epoch AI")]);
  return { trending, epoch };
}
