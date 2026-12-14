// The Bets coverage-mood view (sentiment4 b): where coverage leans one way and the price has not followed today, and
// where coverage is far above a question's usual day. Every row is context: "not tested yet" until the registered tests
// are judged. Never a pick, an order or a size. Theme colours only.
import { useServerFn } from "@tanstack/react-start";
import { TestLink } from "@/components/ui/site-link";
import { loadMoodBoard } from "@/lib/sentiment4/board.functions";
import type { MoodBoard, MoodBoardRow } from "@/lib/sentiment4/bets.server";
import { signedMinus } from "@/lib/signed-text";
import { useVisiblePoll } from "@/lib/use-visible-poll";

const cents = (p: number | null) => (p == null ? "–" : `${Math.round(p * 100)}¢`);
const pts = (d: number | null) => (d == null ? "–" : `${signedMinus(d * 100, 0)} pts`);

function Rows({ rows, empty }: { rows: MoodBoardRow[]; empty: string }) {
  if (!rows.length) return <p className="text-[12px] text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={`${r.venue}|${r.eventId}`} className="py-1.5 text-[12px]">
          <p className="font-medium">
            {r.url ? (
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted">
                {r.event}
              </a>
            ) : (
              r.event
            )}{" "}
            <span className="text-muted">
              · {r.venue === "kalshi" ? "Kalshi" : "Polymarket"} · {r.category}
            </span>
          </p>
          <p>{r.line}</p>
          <p className="text-muted">
            {r.outcome}: {cents(r.price)}, {pts(r.changeDay)} today{r.buzz != null ? ` · coverage ${r.buzz.toFixed(1)}× its usual day` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function BetMoodBoard() {
  const read = useServerFn(loadMoodBoard);
  const v = useVisiblePoll<MoodBoard | { failed: string }>("bet-mood-board", () => read().catch(() => null), 30 * 60_000, { aligned: true });
  if (v === undefined) return <p className="text-[12px] text-muted">Reading the coverage moods…</p>;
  if (v == null || "failed" in v) return <p className="text-[12px] text-muted">{v && "failed" in v ? v.failed : "The coverage moods could not be read just now."}</p>;
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3" aria-label="Coverage mood across bets">
      <h2 className="text-sm font-medium">Coverage mood across bets</h2>
      <p className="text-xs text-muted">
        {v.covered} questions with matched coverage in the last day, {v.leaning} of them leaning one way. Each story's stance toward the outcome is {v.source === "rules-v1" ? "read by the site's stance rules" : "read by the stance model"}; copies count once and one outlet at most twice.{" "}
        <span className="rounded border border-border px-1 text-[10px] font-medium uppercase tracking-wide">not tested yet</span>: whether a mood or a gap says anything the price does not is a registered test (<TestLink id={v.registerIds[0]} />, <TestLink id={v.registerIds[1]} />).
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-[13px] font-medium">Coverage leans one way, price has not followed today</h3>
          <Rows rows={v.gaps} empty="No question where coverage leans one way and the price stayed flat or went the other way today." />
        </div>
        <div>
          <h3 className="text-[13px] font-medium">Most coverage against its own usual day</h3>
          <Rows rows={v.buzz} empty="No question with at least twice its usual coverage today (each needs 3 earlier days kept)." />
        </div>
      </div>
      {v.byCategory.length > 0 && (
        <p className="mt-3 text-[11px] text-muted">By category: {v.byCategory.map((c) => `${c.category} ${c.covered} covered (${c.leaning} leaning)`).join(" · ")}.</p>
      )}
    </section>
  );
}
