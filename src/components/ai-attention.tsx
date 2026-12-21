import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, useFeed } from "@/components/feed-panel";
import { loadAiAttentionView } from "@/lib/ai-attention.functions";

const flop = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x <= 0 ? "–" : `1e${Math.log10(x).toFixed(1)}`);
const params = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || x <= 0 ? "–" : x >= 1e9 ? `${(x / 1e9).toFixed(x >= 1e11 ? 0 : 1)}B` : `${(x / 1e6).toFixed(0)}M`);

/** AI tab: models getting attention on Hugging Face, and Epoch AI's newest notable models. Context only. */
export function AiAttention() {
  const read = useServerFn(loadAiAttentionView);
  const v = useFeed(read, 15 * 60_000);
  const f = <K extends "trending" | "epoch">(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel title="AI models: attention and new releases" intro="Which models people are looking at on Hugging Face right now, and the newest models in Epoch AI's record of notable AI models.">
      {/* tabs24: each block's "Reading…" became its table and moved the page under it (events/themes 0.43 wide, live check
          after tabs23: about 700 px and 400 px); each holds about that while read. */}
      <FeedBlock title="Trending on Hugging Face" feed={f("trending")} href="https://huggingface.co/models" hold="min-h-[42rem]">
        {(rows) => (
          <Table
            head={["Model", "Task", "Likes", "Downloads (30 days)", "Last updated"]}
            min={620}
            rows={rows.map((m) => [<a href={m.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{m.id}</a>, m.task ?? "–", num(m.likes), num(m.downloads), day(m.updated)])}
          />
        )}
      </FeedBlock>
      <FeedBlock
        title="Newest notable models (Epoch AI)"
        feed={f("epoch")}
        href="https://epoch.ai/data/ai-models"
        hold="min-h-[24rem]"
        extra={<p className="mt-1 text-xs text-muted">Data: Epoch AI, “Data on Notable AI Models”, epoch.ai/data/ai-models, licensed CC BY 4.0.</p>}
      >
        {(d) => (
          <>
            <p className="text-sm">{num(d.total)} notable models on record; {num(d.last90Days)} published in the last 90 days; newest {day(d.newestDate)}.</p>
            <Table
              head={["Model", "Organisation", "Published", "Parameters", "Training compute (FLOP)", "Open weights"]}
              min={720}
              rows={d.newest.map((m) => [m.link ? <a href={m.link} target="_blank" rel="noreferrer" className="underline underline-offset-2">{m.model}</a> : m.model, m.org ?? "–", day(m.date), params(m.parameters), flop(m.compute), m.openWeights ?? "–"])}
            />
            <p className="mt-1 text-xs text-muted">Compute and size are blank where Epoch has no estimate yet, which is common for new closed models.</p>
          </>
        )}
      </FeedBlock>
    </Panel>
  );
}
