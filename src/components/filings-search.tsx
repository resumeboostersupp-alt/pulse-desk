import { useEffect, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { SecHoldNote } from "@/components/source-hold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { UntestedChip } from "@/components/ui/untested-chip";
import { searchFilingsFn } from "@/lib/filings/search.functions";
import { DAY_CHOICES, DEFAULT_INPUT, KINDS, KIND_WORDS, acceptedWords, clockWords, isToday, lateWords, marked, type SearchAnswer, type SearchInput, type SearchRow } from "@/lib/filings/search";

const n = (x: number) => x.toLocaleString("en-US");
const field = "min-h-9 rounded-md border border-border bg-bg px-2 text-xs";
/** Words to start from: what a paper may say, not a list of good news. */
const TRY = ['"record revenue"', '"raised guidance"', "backlog", '"going concern"', '"material weakness"'];

function Row({ r, ts, today, onOpen }: { r: SearchRow; ts: readonly string[]; today: boolean; onOpen?: (symbol: string) => void }) {
  return (
    <li className="px-4 py-2 text-xs sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {r.symbol ? onOpen ? <button type="button" className="cell-tap font-mono text-sm font-semibold hover:underline" onClick={() => onOpen(r.symbol!)}>{r.symbol}</button> : <span className="font-mono text-sm font-semibold">{r.symbol}</span> : null}
        <span className="truncate text-muted" title={r.name}>{r.name}</span>
        <span className="rounded border border-border px-1.5 py-0.5">{r.what} ({r.form})</span>
        <span className="font-mono text-muted" title="When the SEC took the paper in. It was public from then.">{today && r.acceptedAt ? clockWords(r.acceptedAt) : acceptedWords(r.acceptedAt, r.filed)}</span>
        {r.url ? <a className="ml-auto underline" href={r.url} target="_blank" rel="noreferrer noopener">Read it at the SEC</a> : null}
      </div>
      {r.sentences.map((s, i) => (
        <p key={i} className="mt-1"><span className="text-muted">{s.from}: </span>&ldquo;{marked(s.text, ts).map((p, k) => (p.hit ? <mark key={k} className="rounded bg-primary/20 text-fg">{p.text}</mark> : p.text))}&rdquo;</p>
      ))}
      {!r.sentences.length && r.read === "waiting" ? <p className="mt-1 text-muted">The site has not read this paper yet.</p> : null}
    </li>
  );
}

/** Earnings and filings search (earn1): company, kind, days and words over what the site stores. Facts, no call. */
export function FilingsSearch({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const ask = useServerFn(searchFilingsFn);
  const [input, setInput] = useState<SearchInput>(DEFAULT_INPUT);
  const [got, setGot] = useState<{ answer: SearchAnswer | null; unavailable: string | null } | undefined>(undefined);
  const turn = useRef(0);
  const run = (next: SearchInput) => {
    const mine = ++turn.current;
    setInput(next);
    setGot(undefined);
    ask({ data: next }).then((v) => mine === turn.current && setGot(v)).catch(() => mine === turn.current && setGot({ answer: null, unavailable: "The search did not answer. Search again in a moment." }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => run(DEFAULT_INPUT), []);
  const submit = (e: FormEvent) => { e.preventDefault(); run(input); };
  const a = got?.answer, c = a?.coverage;
  // Today's papers under their own heading: the rows come newest first.
  const now = Date.now(), today = (a?.rows ?? []).filter((r) => isToday(r, now)), older = (a?.rows ?? []).filter((r) => !isToday(r, now));
  const list = (rows: readonly SearchRow[], isNew: boolean) => <ol className="divide-y divide-border">{rows.map((r) => <Row key={r.url ?? `${r.cik}:${r.filed}:${r.what}`} r={r} ts={a?.terms ?? []} today={isNew} onOpen={onOpen} />)}</ol>;
  return (
    <Panel label="Earnings and filings search">
      <PanelHeader eyebrow="Catalysts · search" title="Search earnings and company filings" aside={<UntestedChip note="What companies filed, in their own words. The site does not sort it into good and bad news: no such rule has passed a check yet. Nothing here is a BUY." />}>
        Find a company&apos;s results, reports and news filed with the SEC. Newest first, each with a link to the paper.<SecHoldNote />
      </PanelHeader>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 sm:px-5" role="search" aria-label="Search company filings">
        <input aria-label="Company or ticker" placeholder="company or ticker" className={`${field} w-40`} maxLength={60} value={input.company} onChange={(e) => setInput({ ...input, company: e.target.value })} />
        <input aria-label="Words in the paper" placeholder={'words, or "exact phrase"'} className={`${field} w-52`} maxLength={80} value={input.words} onChange={(e) => setInput({ ...input, words: e.target.value })} />
        <select aria-label="Kind of filing" className={field} value={input.kind} onChange={(e) => run({ ...input, kind: e.target.value as SearchInput["kind"] })}>{KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}</select>
        <select aria-label="How far back" className={field} value={input.days} onChange={(e) => run({ ...input, days: Number(e.target.value) })}>{DAY_CHOICES.map((d) => <option key={d} value={d}>{d === 365 ? "last year" : `last ${d} days`}</option>)}</select>
        <button type="submit" className={`${field} border-primary text-primary`}>Search</button>
        <span className="flex flex-wrap items-center gap-1 text-xs text-muted">Try: {TRY.map((w) => <button key={w} type="button" className="cell-tap underline" onClick={() => run({ ...input, words: w, kind: "all", days: 365 })}>{w.replace(/"/g, "")}</button>)}</span>
      </form>
      <div aria-live="polite">
        {got === undefined ? <p className="px-4 py-3 text-sm text-muted sm:px-5">Searching…</p> : !a ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{got.unavailable}</p> : a.note ? <p className="px-4 py-3 text-sm text-muted sm:px-5">{a.note}</p> : a.rows.length ? (
          <>
            {today.length ? <><h3 className="border-b border-border px-4 py-2 text-xs font-semibold sm:px-5">Today</h3>{list(today, true)}{older.length ? <h3 className="border-y border-border px-4 py-2 text-xs font-semibold sm:px-5">Earlier</h3> : null}</> : null}
            {older.length ? list(older, false) : null}
            {a.more ? <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">The newest {a.rows.length} are shown. Add a company, a word or fewer days to see others.</p> : null}
          </>
        ) : <p className="px-4 py-3 text-sm text-muted sm:px-5">{a.terms.length ? "No kept sentence has these words in the days chosen. The papers themselves may still say it." : "No filing of this kind is stored for the days chosen."}</p>}
      </div>
      {c ? (
        <p className="border-t border-border px-4 py-2 text-[11px] text-muted sm:px-5" data-lineage="sec-filing">
          Words are looked for only in the sentences the site keeps, from {n(c.withSentences)} papers: what a results release says about its forecast, sentences new in a yearly or quarterly report, and the sentence behind a warning. Whole papers are not kept.
          The papers of {n(c.companiesRead)} of {n(c.companies)} companies are read so far. {lateWords(c.late)}{c.newestAccepted ? `; the newest here is from ${acceptedWords(c.newestAccepted, c.newestAccepted.slice(0, 10))}` : ""}.
        </p>
      ) : null}
    </Panel>
  );
}
