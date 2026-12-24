// My day (nextlevel bet 3; owner YES 2026-12-14): Today's first section. For the stocks this person watches and the bets
// they track: next events within 7 days, the passed range and the last close against it, the last session's move,
// each tracked bet's price for the side held and when it settles; market-wide releases today; their newest alerts.
// Also the bet tracker (bet 8: bets entered by hand, no exchange account, no orders, no sizing) and "Alerts that reach
// you" (bet 2: browser push, a private feed, settings). A separate component from the "What holds up" strip.
// Every reading keeps its label: the range is the one that passed its test; everything else is context.
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { readWithin } from "@/components/client-watch";
import { Fold } from "@/components/ui/fold";
import { readWatch, WATCH_EVENT } from "@/components/watch-star";
import { feedAddress, findBetsToTrack, loadMyDayView, loadReachState, pushSubscribe, saveAlertPrefs, trackBet, untrackBet, type BetPick, type MyDayView, type ReachState } from "@/lib/reach.functions";
import { REACH_KINDS, REACH_KIND_WORDS, TIME_ZONES, type ReachKind } from "@/lib/reach/rules";

export const MYDAY_EVENT = "pulse-desk-myday-changed";
const DASH = "–";
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 1) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%` : DASH);
const cents = (x: number | null | undefined) => (num(x) ? `${Math.round(x * 100)}¢` : DASH);
const centsSigned = (x: number | null | undefined) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 100))}¢` : DASH);
const price = (x: number | null | undefined) => (num(x) ? (x >= 1 ? x.toFixed(2) : x.toFixed(4)) : DASH);
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "text-muted");
const nyTime = (iso: string | null | undefined) => (iso ? `${new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET` : DASH);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const btn = "min-h-9 rounded-md border border-border px-3 text-sm hover:border-primary hover:text-primary disabled:opacity-50";
const input = "min-h-9 rounded-md border border-border bg-bg px-2 text-sm";

function announce() {
  window.dispatchEvent(new Event(MYDAY_EVENT));
}

export function MyDay({ onOpenSymbol, onGo }: { onOpenSymbol?: (symbol: string) => void; onGo?: (tab: string) => void }) {
  const fetchDay = useServerFn(loadMyDayView);
  const [view, setView] = useState<MyDayView | null | undefined>(undefined);
  const load = useCallback(async () => {
    const symbols = readWatch().map((w) => w.symbol.toUpperCase());
    try {
      // clientwatch: a read that never answers ends in the honest line below, not "Reading your day…" for good.
      setView(await readWithin(fetchDay({ data: { symbols } }), "My day"));
    } catch {
      setView(null);
    }
  }, [fetchDay]);
  useEffect(() => {
    void load();
    let t = 0;
    // The watchlist sync writes the server copy first; read again a moment after a star changes.
    const again = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => void load(), 2500);
    };
    window.addEventListener(WATCH_EVENT, again);
    window.addEventListener(MYDAY_EVENT, again);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(WATCH_EVENT, again);
      window.removeEventListener(MYDAY_EVENT, again);
    };
  }, [load]);

  if (view === undefined) return <p className="px-4 py-3 text-sm text-muted sm:px-5">Reading your day…</p>;
  if (view === null) return <p className="px-4 py-3 text-sm text-muted sm:px-5">{DASH} My day could not be read just now; the rest of Today is below.</p>;
  const empty = !view.stocks.length && !view.bets.length;
  return (
    <div className="space-y-4 px-4 py-3 text-sm sm:px-5">
      {empty ? (
        <p className="text-muted">Star a stock, future or coin (on its page or any list) or track a bet you hold below, and this section lists what is due for them in the next 7 days, how far they moved, and their tested range.</p>
      ) : null}
      {view.stocks.length ? <StockRows view={view} onOpenSymbol={onOpenSymbol} /> : null}
      {view.releases.length ? (
        <div>
          <h3 className="mb-1 font-medium">Market-wide today</h3>
          <ul className="space-y-0.5">
            {view.releases.map((r, i) => (
              <li key={i}>
                {r.title}
                {r.time ? <span className="text-muted"> · {r.time}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.person ? <Tracker view={view} /> : <p className="text-xs text-muted">Signed-in family members can also track bets they hold and get alerts with the browser closed.</p>}
      {view.alerts.length ? (
        <div>
          <h3 className="mb-1 font-medium">Your newest alerts</h3>
          <ul className="space-y-1">
            {view.alerts.map((a) => (
              <li key={a.id}>
                <span className={a.immediate ? "font-medium" : ""}>{a.title}</span> <span className="text-xs text-muted">· {nyTime(a.made_at)}{a.immediate ? (a.released_at ? " · sent" : " · waits for quiet hours to end") : " · feed only"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.person ? <ReachSettings /> : null}
      {view.unavailable.length ? <p className="text-xs text-muted">Could not read just now: {view.unavailable.join(", ")}.</p> : null}
      <p className="text-[11px] text-muted">
        Read {nyTime(view.at)} from Pulse Desk's stored data. Information only, not advice; no orders are placed.
        {onGo ? (
          <>
            {" "}
            <button type="button" className="underline hover:text-fg max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" onClick={() => onGo("record")}>
              The range's live record
            </button>
            .
          </>
        ) : null}
      </p>
    </div>
  );
}

function StockRows({ view, onOpenSymbol }: { view: MyDayView; onOpenSymbol?: (symbol: string) => void }) {
  return (
    <div>
      <h3 className="mb-1 font-medium">Your watchlist</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3 font-normal">Market</th>
              <th className="py-1 pr-3 font-normal text-right">Last close</th>
              <th className="py-1 pr-3 font-normal">
                Tested range <Pill tone="accent" title={`${view.rangeTest.words} Register ${view.rangeTest.id}.`}>Tested</Pill>
              </th>
              <th className="py-1 font-normal">Next 7 days</th>
            </tr>
          </thead>
          <tbody>
            {view.stocks.map((s) => (
              <tr key={s.symbol} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">
                  {onOpenSymbol ? (
                    <button type="button" className="font-medium hover:text-primary" onClick={() => onOpenSymbol(s.symbol)}>
                      {s.symbol}
                    </button>
                  ) : (
                    <span className="font-medium">{s.symbol}</span>
                  )}
                </td>
                <td className="py-1.5 pr-3 tabular-nums text-right">
                  {s.last ? (
                    <>
                      {price(s.last.close)} <span className={tone(s.last.move)}>{pct(s.last.move)}</span>
                      <div className="text-[11px] text-muted">{s.last.day}</div>
                    </>
                  ) : (
                    <span className="text-muted">{DASH}</span>
                  )}
                </td>
                <td className="py-1.5 pr-3 tabular-nums">
                  {s.range ? (
                    <>
                      {price(s.range.lo)} to {price(s.range.hi)}{" "}
                      {s.range.side === "above" || s.range.side === "below" ? <Pill tone={s.range.side === "above" ? "up" : "down"}>Closed {s.range.side}</Pill> : s.range.side === "inside" ? <span className="text-xs text-muted">inside</span> : null}
                      <div className="text-[11px] text-muted">
                        {s.range.horizon} sessions from {s.range.slot}, through {s.range.through}; about 80 in 100 closes land inside
                      </div>
                    </>
                  ) : (
                    <span className="text-xs text-muted">{DASH} no tested range (stocks with enough stored closes only)</span>
                  )}
                </td>
                <td className="py-1.5">
                  {s.events.length ? (
                    <ul>
                      {s.events.map((e, i) => (
                        <li key={i}>
                          <span className="tabular-nums">{e.date}</span> {e.words}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-xs text-muted">none stored</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ bet tracker (bet 8)

const STATE_WORDS = { open: "open", won: "settled: paid out", lost: "settled: did not pay out", void: "voided", unknown: "no price stored" } as const;

function Tracker({ view }: { view: MyDayView }) {
  const untrack = useServerFn(untrackBet);
  return (
    <div>
      <h3 className="mb-1 font-medium">
        Bets you track <Pill title="Prices are the exchanges' stored prices for the side you hold, not a forecast. Your own price and the difference are plain arithmetic on what you entered.">Context</Pill>
      </h3>
      {view.bets.length ? (
        <ul className="space-y-2">
          {view.bets.map((b) => (
            <li key={`${b.venue}|${b.id}|${b.side}`} className="rounded-md border border-border p-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <span className="font-medium">{b.event || b.id}</span>
                  {b.outcome ? <span className="text-muted"> · {b.outcome}</span> : null}
                  <span className="text-xs text-muted"> · {b.venue === "kalshi" ? "Kalshi" : "Polymarket"} · you hold {b.side.toUpperCase()}</span>
                </span>
                <button type="button" className="text-xs text-muted underline hover:text-fg" onClick={() => void untrack({ data: { venue: b.venue, id: b.id, side: b.side } }).then(announce)}>
                  Stop tracking
                </button>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                <span>Now {cents(b.line.now)}</span>
                <span className={tone(b.line.change)}>Since the last daily mark {centsSigned(b.line.change)}</span>
                <span>Your price {cents(b.paid)}</span>
                <span className={tone(b.line.perContract)}>Difference per contract {centsSigned(b.line.perContract)}</span>
                {num(b.contracts) ? <span>{b.contracts} contracts</span> : null}
                <span className="text-muted">
                  {STATE_WORDS[b.line.state]}
                  {b.line.state === "open" && num(b.settlesInHours) ? (b.settlesInHours >= 0 ? ` · closes in ${b.settlesInHours < 72 ? `${b.settlesInHours} h` : `${Math.round(b.settlesInHours / 24)} days`}` : " · closed, waiting for its result") : ""}
                </span>
              </div>
              {b.note ? <p className="mt-1 text-xs text-muted">{b.note}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">None yet.</p>
      )}
      <Fold summary="Add a bet you hold" lazy>
        <AddBet />
      </Fold>
    </div>
  );
}

function AddBet() {
  const find = useServerFn(findBetsToTrack);
  const track = useServerFn(trackBet);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<BetPick[] | null>(null);
  const [pick, setPick] = useState<BetPick | null>(null);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [paid, setPaid] = useState("");
  const [contracts, setContracts] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const search = async () => {
    setPick(null);
    setMsg(null);
    setFound(await find({ data: { q } }).catch(() => []));
  };
  const save = async () => {
    if (!pick) return;
    const p = paid.trim() === "" ? null : Number(paid) / 100;
    const c = contracts.trim() === "" ? null : Number(contracts);
    const r = await track({ data: { venue: pick.venue, id: pick.id, side, paid: p, contracts: c, note } }).catch(() => ({ ok: false, why: "Could not save just now." }));
    if (r.ok) {
      setMsg("Tracked.");
      setPick(null);
      setFound(null);
      setQ("");
      setPaid("");
      setContracts("");
      setNote("");
      announce();
    } else setMsg(r.why ?? "Could not save.");
  };
  return (
    <div className="space-y-2 py-2 text-sm">
      <p className="text-xs text-muted">Find the bet in Pulse Desk's stored list of open bets, then say which side you hold and, if you like, your price. Nothing is sent to an exchange.</p>
      <div className="flex gap-2">
        <input className={`${input} flex-1`} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} placeholder="Words from the question, or its id" aria-label="Find a bet" />
        <button type="button" className={btn} onClick={() => void search()} disabled={q.trim().length < 2}>
          Find
        </button>
      </div>
      {found && !found.length ? <p className="text-xs text-muted">No open bet in the stored list matches.</p> : null}
      {found && found.length && !pick ? (
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {found.map((f) => (
            <li key={`${f.venue}|${f.id}`}>
              <button type="button" className="w-full rounded-md border border-border p-2 text-left hover:border-primary" onClick={() => setPick(f)}>
                {f.event}
                {f.outcome ? <span className="text-muted"> · {f.outcome}</span> : null}
                <span className="text-xs text-muted">
                  {" "}
                  · {f.venue === "kalshi" ? "Kalshi" : "Polymarket"} · YES {cents(f.price)} · closes {nyTime(f.closesAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {pick ? (
        <div className="space-y-2 rounded-md border border-border p-2">
          <p>
            {pick.event}
            {pick.outcome ? <span className="text-muted"> · {pick.outcome}</span> : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              Side you hold
              <select className={input} value={side} onChange={(e) => setSide(e.target.value === "no" ? "no" : "yes")}>
                <option value="yes">YES</option>
                <option value="no">NO</option>
              </select>
            </label>
            <label className="flex items-center gap-1">
              Your price (¢, optional)
              <input className={`${input} w-20`} inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </label>
            <label className="flex items-center gap-1">
              Contracts (optional)
              <input className={`${input} w-24`} inputMode="decimal" value={contracts} onChange={(e) => setContracts(e.target.value)} />
            </label>
          </div>
          <input className={`${input} w-full`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for yourself (optional)" maxLength={200} aria-label="Note" />
          <div className="flex gap-2">
            <button type="button" className={btn} onClick={() => void save()}>
              Track it
            </button>
            <button type="button" className={btn} onClick={() => setPick(null)}>
              Back
            </button>
          </div>
        </div>
      ) : null}
      {msg ? <p className="text-xs">{msg}</p> : null}
    </div>
  );
}

// ------------------------------------------------------------------ alerts that reach you (bet 2)

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function ReachSettings() {
  const state = useServerFn(loadReachState);
  const subscribe = useServerFn(pushSubscribe);
  const feed = useServerFn(feedAddress);
  const savePrefs = useServerFn(saveAlertPrefs);
  const [s, setS] = useState<ReachState | null>(null);
  const [here, setHere] = useState<"on" | "off" | "unsupported" | "blocked">("off");
  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ immediate: ReachKind[]; quietFrom: number; quietTo: number; tz: string } | null>(null);

  const refresh = useCallback(async () => {
    const next = await state().catch(() => null);
    setS(next);
    if (next?.prefs) setDraft({ immediate: next.prefs.immediate, quietFrom: next.prefs.quietFrom, quietTo: next.prefs.quietTo, tz: next.prefs.tz });
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") return setHere("unsupported");
    if (Notification.permission === "denied") return setHere("blocked");
    const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
    const sub = await reg?.pushManager.getSubscription().catch(() => null);
    setHere(sub ? "on" : "off");
  }, [state]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const turnOn = async () => {
    setMsg(null);
    try {
      if (!s?.pushKey) return setMsg("Push is not set up on the server yet.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setMsg("The browser did not allow notifications.");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(s.pushKey) }));
      const r = await subscribe({ data: { endpoint: sub.endpoint } });
      setMsg(r.ok ? "This browser gets alerts now, even when the desk is closed." : "This browser's push service is not one Pulse Desk sends to.");
    } catch {
      setMsg("Could not switch push on here. On iPhone or iPad, add the desk to the Home Screen first and open it from there.");
    }
    void refresh();
  };
  const turnOff = async () => {
    setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await subscribe({ data: { endpoint: sub.endpoint, off: true } });
        await sub.unsubscribe();
      }
    } catch {
      /* the server drops a subscription the push service says is gone */
    }
    void refresh();
  };
  const makeFeed = async (off = false) => {
    const r = await feed({ data: { off } }).catch(() => ({ url: null }));
    setFeedUrl(r.url);
    void refresh();
  };
  const save = async () => {
    if (!draft) return;
    const r = await savePrefs({ data: draft }).catch(() => null);
    setMsg(r ? "Saved." : "Could not save just now.");
    void refresh();
  };

  if (!s) return null;
  return (
    <Fold summary="Alerts that reach you" hint="push to this browser, a private feed, e-mail when alerts are waiting">
      <div className="space-y-3 py-2 text-sm">
        <div>
          <h4 className="font-medium">Push to this browser</h4>
          <p className="text-xs text-muted">
            {s.pushBrowsers} of your browsers get pushes. A push carries nothing: the desk reads your alerts with your own sign-in when it arrives. On iPhone or iPad it works once the desk is added to the Home Screen.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {here === "on" ? (
              <button type="button" className={btn} onClick={() => void turnOff()}>
                Stop pushes here
              </button>
            ) : here === "off" ? (
              <button type="button" className={btn} onClick={() => void turnOn()} disabled={!s.pushKey}>
                Push alerts to this browser
              </button>
            ) : (
              <span className="text-xs text-muted">{here === "blocked" ? "Notifications are blocked for this site in the browser's settings." : "This browser cannot get pushes."}</span>
            )}
          </div>
        </div>
        <div>
          <h4 className="font-medium">Private feed</h4>
          <p className="text-xs text-muted">An address for any feed reader, with every alert of the last 14 days. Keep it private: anyone with it can read your alerts. A new address stops the old one.</p>
          {feedUrl ? (
            <p className="mt-1 break-all rounded-md border border-border bg-bg p-2 font-mono text-xs">{feedUrl}</p>
          ) : null}
          {feedUrl ? <p className="text-xs text-muted">Shown once: copy it now.</p> : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => void makeFeed()}>
              {s.prefs?.feedOn ? "Make a new address" : "Make a feed address"}
            </button>
            {s.prefs?.feedOn ? (
              <button type="button" className={btn} onClick={() => void makeFeed(true)}>
                Turn the feed off
              </button>
            ) : null}
          </div>
        </div>
        <div>
          <h4 className="font-medium">E-mail</h4>
          <p className="text-xs text-muted">When any alert is sent at once, GitHub e-mails the site's owner that alerts are waiting. The e-mail names nothing (the site's code is public), so open the desk to read them.</p>
        </div>
        {draft ? (
          <div>
            <h4 className="font-medium">What is sent at once</h4>
            <p className="text-xs text-muted">The others go only to your feed and My day.</p>
            <ul className="mt-1 space-y-0.5">
              {REACH_KINDS.map((k) => (
                <li key={k}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={draft.immediate.includes(k)} onChange={(e) => setDraft({ ...draft, immediate: e.target.checked ? [...draft.immediate, k] : draft.immediate.filter((x) => x !== k) })} />
                    {REACH_KIND_WORDS[k]}
                  </label>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span>Quiet hours</span>
              <select className={input} value={draft.quietFrom} onChange={(e) => setDraft({ ...draft, quietFrom: Number(e.target.value) })} aria-label="Quiet from">
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h * 60}>
                    {hhmm(h * 60)}
                  </option>
                ))}
              </select>
              <span>to</span>
              <select className={input} value={draft.quietTo} onChange={(e) => setDraft({ ...draft, quietTo: Number(e.target.value) })} aria-label="Quiet until">
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h * 60}>
                    {hhmm(h * 60)}
                  </option>
                ))}
              </select>
              <select className={input} value={draft.tz} onChange={(e) => setDraft({ ...draft, tz: e.target.value })} aria-label="Time zone">
                {TIME_ZONES.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
              <button type="button" className={btn} onClick={() => void save()}>
                Save
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">Nothing is pushed or e-mailed in quiet hours; what came up then is sent when they end. Same start and end: never quiet.</p>
          </div>
        ) : null}
        {msg ? <p className="text-xs">{msg}</p> : null}
      </div>
    </Fold>
  );
}
