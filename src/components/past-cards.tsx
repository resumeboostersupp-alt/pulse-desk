// card44 (with card37 to 41): two folds under the bet cards: "Find an old card", a list of every card as it was first shown, and "How is
// the made-up $100 doing?", a count and a day for each kind until that day has come. Each reads its rows when it is opened, and not
// before. The words come from src/lib/card44; this file only draws them. No link or button here places a bet.
import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill, type PillTone } from "@/components/ui/pill";
import { GROUPS, groupKind, groupOf, type Group } from "@/lib/card44/ids";
import { standing, type Old } from "@/lib/card44/keep";
import type { PastPage } from "@/lib/card44/keep.server";
import { LUCK_TITLE, luckWords } from "@/lib/card44/luck";
import { loadCardRecord, loadPastCards } from "@/lib/card44/past.functions";
import { CHANGED_TITLE, ENDED_TITLE, endedWords, FIND_ABOUT, FIND_TITLE, MORE_TITLE, NO_CHANGE, NONE_FOUND, NONE_KEPT, NOT_KEPT, oldNote, ON_THE_DAY, ON_THE_DAY_TITLE, OWN_100, partWords, RECORD_TITLE, saidWords, shownAt, standsNow, turnClock, turnWords, WAIT, waitWords, type KindSaid, type RecordLine } from "@/lib/card44/words";

const TONE: Record<string, PillTone> = { BET: "up", "PRACTICE ONLY": "accent", PASS: "warn", DONE: "muted" };
const CANNOT = "We cannot read this right now. Close it and open it again in a minute.";
const keyOf = (c: Old) => `${c.venue}|${c.id}|${c.side}|${c.kind}`;
const BUTTON = "min-h-11 rounded-full border border-border px-4 text-sm text-muted hover:text-fg";

/** One card, whole, as it was first shown; what came later stands below it and changes nothing above. */
export function OldCard({ card, now }: { card: Old; now: number }) {
  const f = card.first, today = new Date(now).toISOString().slice(0, 10);
  return (
    <div className="space-y-3 text-sm" data-old-card={standing(card, now)}>
      <p className="font-medium text-warn">{oldNote(card, now)}</p>
      <div className="space-y-2 rounded-xl border border-border bg-bg px-[min(0.75rem,3.75vw)] py-3">
        <p className="text-muted">{shownAt(card)}</p>
        <p className="flex flex-wrap items-center gap-2"><Pill tone={TONE[f.state] ?? "muted"} dot>{f.state}</Pill>{f.note && <span className="min-w-0 font-medium">{f.note}</span>}</p>
        <dl className="space-y-1.5">
          {([["What", f.what], ["Pay up to", f.pay], ["How much", f.amount], ["Why", f.why]] as const).map(([label, text]) => (
            <div key={label} className="flex flex-wrap gap-x-2">
              <dt className="min-w-[min(4.75rem,100%)] text-muted sm:min-w-[min(5.5rem,100%)]">{label}</dt>
              <dd className="min-w-0 flex-[1_1_7.5em] break-words">{text}</dd>
            </div>
          ))}
        </dl>
        <Fold summary={MORE_TITLE} lazy>
          {card.more ? (
            <div className="space-y-4">
              {card.more.parts.map((p, i) => (
                <section key={p.group ?? i}>
                  {p.group && <h5 className="font-semibold">{p.group}</h5>}
                  <dl className="mt-1 space-y-2">{p.lines.map((m) => <div key={m.label}><dt className="font-medium">{m.label}</dt><dd className="text-muted">{m.text}</dd></div>)}</dl>
                </section>
              ))}
              {!card.more.exact && <p className="text-muted">We wrote this part down a little later than the card. A time or a price in it may be newer.</p>}
            </div>
          ) : <p className="text-muted">{NOT_KEPT}</p>}
        </Fold>
      </div>
      <div>
        <h4 className="font-medium">{CHANGED_TITLE}</h4>
        {card.turns.length ? <ul className="mt-1 space-y-1 text-muted">{card.turns.map((t) => <li key={t.at}><span className="text-fg">{turnClock(t)}:</span> {turnWords(t)}</li>)}</ul> : <p className="text-muted">{NO_CHANGE}</p>}
      </div>
      <div>
        <h4 className="font-medium">{ENDED_TITLE}</h4>
        <p className="text-muted">{endedWords(card, today)}</p>
      </div>
    </div>
  );
}

/** The list from rows already read. */
export function OldCards({ rows, now, filtered }: { rows: readonly Old[]; now: number; filtered: boolean }) {
  if (!rows.length) return <p className="text-sm font-medium" role="status">{filtered ? NONE_FOUND : NONE_KEPT}</p>;
  return (
    <ul className="space-y-2" data-old-cards="">
      {rows.map((c) => (
        <li key={keyOf(c)}>
          <Fold lazy inset summary={<>
            <span className="block text-muted">{turnClock({ at: c.firstAt, is: "over" })} · {groupKind(groupOf(c.kind)).name}</span>
            <span className="block break-words">{c.first.what}</span>
            <span className="block font-normal text-muted">{standsNow(c, now)}</span>
          </>}><OldCard card={c} now={now} /></Fold>
        </li>
      ))}
    </ul>
  );
}

function FindOld() {
  const read = useServerFn(loadPastCards), id = useId(), asked = useRef(0);
  const [group, setGroup] = useState<Group | "">(""), [day, setDay] = useState(""), [page, setPage] = useState<PastPage | null>(null), [state, setState] = useState<"reading" | "read" | "failed">("reading");
  const get = (after: Old | null, had: readonly Old[]) => {
    const mine = ++asked.current;
    setState("reading");
    read({ data: { group: group || null, day: day || null, after: after && { at: after.firstAt, key: keyOf(after) } } })
      .then((p) => { if (mine !== asked.current) return; setPage(p && { ...p, rows: [...had, ...p.rows] }); setState(p ? "read" : "failed"); })
      .catch(() => { if (mine === asked.current) setState("failed"); });
  };
  useEffect(() => { setPage(null); get(null, []); return () => { asked.current++; }; }, [group, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = "min-h-11 max-w-full rounded-lg border border-muted bg-bg px-3";
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">{FIND_ABOUT}</p>
      <div className="flex flex-wrap gap-3">
        <label htmlFor={`${id}-kind`} className="flex min-w-0 max-w-full flex-col gap-1"><span>Kind</span>
          <select id={`${id}-kind`} className={box} value={group} onChange={(e) => setGroup(e.target.value as Group | "")}><option value="">All kinds</option>{GROUPS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
        </label>
        <label htmlFor={`${id}-day`} className="flex min-w-0 max-w-full flex-col gap-1"><span>Day it was first shown</span>
          <input id={`${id}-day`} type="date" className={box} value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        {(group || day) && <button type="button" className={`${BUTTON} self-end`} onClick={() => { setGroup(""); setDay(""); }}>Show all</button>}
      </div>
      {page && <OldCards rows={page.rows} now={Date.parse(page.now)} filtered={!!(group || day)} />}
      {state === "reading" && <p className="text-muted" role="status">Reading the old cards</p>}
      {state === "failed" && <p role="status">{CANNOT}</p>}
      {state === "read" && page?.more && <button type="button" className={BUTTON} onClick={() => get(page.rows.at(-1) ?? null, page.rows)}>Show older cards</button>}
    </div>
  );
}

/** The money left at the end of each day, with the $100 it began with as a line. */
function Curve({ said }: { said: KindSaid }) {
  const xs = [said.points[0]?.[1] ?? 100, ...said.points.map(([, m]) => m)], all = [100, ...xs], lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  if (said.points.length < 2) return null;
  const line = [100, ...said.points.map(([, m]) => m)], x = (i: number) => 4 + (i * 292) / (line.length - 1), y = (m: number) => 76 - ((m - lo) * 72) / span;
  return (
    <svg viewBox="0 0 300 80" className="h-20 w-full max-w-md text-fg" role="img" aria-label={`The made-up $100 from ${said.points[0][0]} to ${said.points.at(-1)![0]}. The sentence above gives the figures.`}>
      <line x1="4" x2="296" y1={y(100)} y2={y(100)} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="4 4" />
      <polyline points={line.map((m, i) => `${x(i).toFixed(1)},${y(m).toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** From lines already read. Until a kind's day it holds a count and a date. */
export function CardRecord({ lines }: { lines: readonly RecordLine[] }) {
  const waiting = lines.some((l) => !l.said);
  return (
    <div className="space-y-3 text-sm" data-card-record="">
      {lines.every((l) => !l.said) && <p className="font-medium">{WAIT.lead}</p>}
      {waiting && <p>{WAIT.why}</p>}
      <p className="text-muted">{OWN_100}</p>
      <ul className="divide-y divide-border">
        {lines.map((l) => (
          <li key={l.id} className="space-y-1 py-2" data-record-kind={l.id} data-said={l.said ? "" : undefined}>
            <p className="font-medium">{l.name}</p>
            {l.said ? <>
              {saidWords(l.said).map((s, i) => <p key={s}>{s}{i === 0 && <Curve said={l.said!} />}</p>)}
              <ul className="space-y-1 text-muted">{l.said.parts.map((p) => <li key={p.name}><span className="text-fg">{p.name}:</span> {partWords(p)}</li>)}</ul>
            </> : <p className="text-muted">{waitWords(l)}</p>}
          </li>
        ))}
      </ul>
      {waiting && <div><h4 className="font-medium">{ON_THE_DAY_TITLE}</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-muted">{ON_THE_DAY.map((s) => <li key={s}>{s}</li>)}</ul></div>}
      <div><h4 className="font-medium">{LUCK_TITLE}</h4>{luckWords().map((s) => <p key={s} className="mt-1 text-muted">{s}</p>)}</div>
    </div>
  );
}
function ReadRecord() {
  const read = useServerFn(loadCardRecord), [lines, setLines] = useState<RecordLine[] | null | undefined>(undefined);
  useEffect(() => { let live = true; read().then((l) => live && setLines(l)).catch(() => live && setLines(null)); return () => { live = false; }; }, [read]);
  return lines ? <CardRecord lines={lines} /> : <p className="text-sm text-muted" role="status">{lines === undefined ? "Reading the count" : CANNOT}</p>;
}

/** What stands under the cards while the switch is on. */
export function PastCards() {
  return (
    <div className="space-y-2" data-past-cards="">
      <Fold lazy inset summary={FIND_TITLE}><FindOld /></Fold>
      <Fold lazy inset summary={RECORD_TITLE}><ReadRecord /></Fold>
    </div>
  );
}
