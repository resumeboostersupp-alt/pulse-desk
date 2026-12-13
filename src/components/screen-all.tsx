import { AnswerLine } from "@/components/ui/answer-line";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { useSqueezeMap } from "@/components/squeeze-watch";
import { useDriversMap } from "@/components/drivers-panel";
import { streamSourceOf, useStreamPrice } from "@/lib/use-stream-price";
import { screenResults } from "@/lib/screen-results";
import { loadSavedOutcome, loadScreenAll, type ScreenAllLoad, type SavedOutcomeLoad } from "@/lib/screen-all.functions";
import {
  DASH, DEFAULT_COLUMNS, EMPTY_SCREEN, FIELDS, FIELD_BY_ID, KINDS, MEMBERS_MAX, PRESETS, SAVED_KEY, TRUST_TONE,
  activePresets, coverage as coverageOf, decodeShared, encodeShared, facetValues, formatValue, leadAnswer, parseBound, parseSaved, passesScreen,
  presetEmptyFields, presetScreen, presetTrust, rowAnswer, ruleWords, savedOutcome, screenCsv, snapValue, sortRows, upsertSaved, visibleColumns, windowRows,
  type FieldId, type Preset, type Rule, type SavedScreen, type Screen, type SnapRow, type Snapshot, type SortKey, type ValueOf,
} from "@/lib/screen-all";

// The Screener's "every instrument" list (2026-12-07 late). Leads with the plain answer to "will these go up or
// down?" and how far to trust it, then the rows. Live prices come from the shared stream for the rows on screen; every
// other figure is a stored one, named with its source and as-of time in "Where the figures come from".

const ROW_H = 44;
const CARD_H = 96;
const VIEW_H = 520;
const SCREEN_WORDS: Record<string, string> = Object.fromEntries(screenResults.rows.map((r) => [r.id, r.verdict]));
const toneClass = (t: "up" | "warn" | "muted" | "down") => (t === "up" ? "text-up" : t === "down" ? "text-down" : t === "warn" ? "text-warn" : "text-muted");
const signTone = (v: number | null) => (v == null ? "text-muted" : v > 0 ? "text-up" : v < 0 ? "text-down" : "");

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 640px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return narrow;
}

const streamId = (r: SnapRow) => (r.pk === "crypto" ? (r.id ?? r.s) : (r.st ?? r.id ?? r.s));
const liveKind = (r: SnapRow) => (r.pk === "crypto" ? "crypto" : r.pk === "fx" ? "fx" : r.pk === "futures" ? "futures" : "equity") as "crypto" | "fx" | "futures" | "equity";

/** Today's change from the stream (Yahoo: from the previous close; Coinbase: over 24 hours), once a tick arrives. */
function LiveChange({ row }: { row: SnapRow }) {
  const ref = useRef<HTMLSpanElement>(null);
  const q = useStreamPrice(streamId(row), streamSourceOf(streamId(row), liveKind(row)), ref);
  const c = q?.change ?? null;
  return (
    <span ref={ref} className={`font-mono tabular-nums ${signTone(c)}`} title={row.pk === "crypto" ? "Change over 24 hours, Coinbase stream" : "Change from the previous close, Yahoo stream"}>
      {c == null ? DASH : formatValue(c, "pct")}
    </span>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ScreenAll({ onOpen }: { onOpen: (row: SnapRow) => void }) {
  const fetchAll = useServerFn(loadScreenAll);
  const fetchOutcome = useServerFn(loadSavedOutcome);
  const [load, setLoad] = useState<ScreenAllLoad | null>(null);
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const t0 = performance.now();
    fetchAll()
      .then((x) => {
        if (!alive) return;
        setLoad(x);
        setMs(Math.round(performance.now() - t0));
      })
      .catch(() => alive && setLoad({ unavailable: "The snapshot could not be loaded." }));
    return () => {
      alive = false;
    };
  }, [fetchAll]);
  const snap: Snapshot | null = load && "rows" in load ? load : null;

  // The site's own lists, merged on the page (only stocks on the Explosive and Under $10 lists carry them).
  const squeeze = useSqueezeMap();
  const dx = useDriversMap("explosive");
  const du = useDriversMap("under10");
  const value = useCallback<ValueOf>(
    (row, field) => {
      if (field === "bull" || field === "bear" || field === "squeezeStage" || field === "squeezeV2" || field === "dilution") {
        if (row.pk !== "equity") return null;
        const d = dx?.get(row.s) ?? du?.get(row.s) ?? null;
        if (field === "bull") return d ? d.bull : null;
        if (field === "bear") return d ? d.bear : null;
        if (field === "dilution") return d?.dilution90 == null ? null : d.dilution90 ? 1 : 0;
        const q = squeeze?.get(row.s);
        if (field === "squeezeV2") {
          const b = q?.v2?.badge;
          return b === "IGNITION" ? 2 : b === "SETUP" ? 1 : b === "NONE" ? 0 : null;
        }
        if (q) return q.stages.filter((x) => x.on === true).length;
        const st = d?.squeezeStage ?? null;
        return st != null && Number.isFinite(st) ? st : null;
      }
      return snapValue(row, field);
    },
    [dx, du, squeeze],
  );

  const [screen, setScreen] = useState<Screen>(EMPTY_SCREEN);
  const [cols, setCols] = useState<FieldId[]>(DEFAULT_COLUMNS);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "cap", dir: -1 });
  // A shared link (?screen=...) opens that screen.
  useEffect(() => {
    try {
      const got = decodeShared(new URLSearchParams(window.location.search).get("screen"));
      if (got) {
        setScreen(got.screen);
        if (got.cols) setCols(got.cols);
        if (got.sort) setSort(got.sort);
      }
    } catch { /* no window */ }
  }, []);

  const rows = useMemo(() => snap?.rows ?? [], [snap]);
  const shown = useMemo(() => sortRows(rows.filter((r) => passesScreen(r, screen, value)), sort.key, sort.dir, value), [rows, screen, sort, value]);
  const cover = useMemo(() => coverageOf(rows, value), [rows, value]);
  const colsShown = useMemo(() => visibleColumns(cols, shown, value), [cols, shown, value]);
  const kindCount = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows) c[r.k] = (c[r.k] ?? 0) + 1;
    return c;
  }, [rows]);
  const verdicts = useMemo(() => snap?.verdicts ?? {}, [snap]);
  const trusted = useMemo(() => PRESETS.map((p) => ({ preset: p, ...presetTrust(p, verdicts, SCREEN_WORDS) })), [verdicts]);
  const active = useMemo(() => {
    const ids = new Set(activePresets(screen).map((p) => p.id));
    return trusted.filter((t) => ids.has(t.preset.id));
  }, [screen, trusted]);
  const lead = leadAnswer(active, shown.length);

  // Saved screens (this browser) and the link.
  const [saved, setSaved] = useState<SavedScreen[]>([]);
  const [name, setName] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    try {
      setSaved(parseSaved(window.localStorage.getItem(SAVED_KEY)));
    } catch { /* storage off */ }
  }, []);
  const keep = (list: SavedScreen[]) => {
    setSaved(list);
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    } catch { /* storage off */ }
  };
  const code = encodeShared({ screen, cols, sort });
  const share = () => {
    const url = `${window.location.origin}${window.location.pathname}?screen=${code}${window.location.hash}`;
    window.history.replaceState(null, "", url);
    navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => setCopied(false));
    window.setTimeout(() => setCopied(false), 2000);
  };
  const saveScreen = () => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    keep(upsertSaved(saved, { name: n, code, savedAt: new Date().toISOString(), day: snap?.day ?? null, members: shown.slice(0, MEMBERS_MAX).map((r) => [r.s, snapValue(r, "lastClose")]) }));
    setName("");
  };
  const openSaved = (s: SavedScreen) => {
    const got = decodeShared(s.code);
    if (!got) return;
    setScreen(got.screen);
    if (got.cols) setCols(got.cols);
    if (got.sort) setSort(got.sort);
  };
  const [outcomes, setOutcomes] = useState<Record<string, SavedOutcomeLoad | "busy">>({});
  const checkSaved = (s: SavedScreen) => {
    setOutcomes((o) => ({ ...o, [s.name]: "busy" }));
    fetchOutcome({ data: { symbols: s.members.map((m) => m[0]), day: s.day } })
      .then((x) => setOutcomes((o) => ({ ...o, [s.name]: x })))
      .catch(() => setOutcomes((o) => ({ ...o, [s.name]: { day: null, closes: {}, all: { avg: null, n: 0 } } })));
  };

  // Building a rule.
  const [field, setField] = useState<FieldId>("ret20");
  const [lo, setLo] = useState("");
  const [hi, setHi] = useState("");
  const def = FIELD_BY_ID[field];
  const addRule = () => {
    const r: Rule = def.unit === "flag" ? { field, min: lo === "no" ? null : 1, max: lo === "no" ? 0 : null } : { field, min: parseBound(lo, def.unit), max: parseBound(hi, def.unit) };
    setScreen((s) => ({ ...s, rules: [...s.rules.filter((x) => x.field !== field), r] }));
    setLo("");
    setHi("");
  };
  const applyPreset = (p: Preset) => {
    const on = active.some((a) => a.preset.id === p.id);
    if (on) setScreen((s) => ({ ...s, rules: s.rules.filter((r) => !p.screen.rules.some((x) => x.field === r.field)) }));
    else {
      const ps = presetScreen(p);
      setScreen((s) => ({ ...s, kinds: ps.kinds.length ? ps.kinds : s.kinds, rules: [...s.rules.filter((r) => !ps.rules.some((x) => x.field === r.field)), ...ps.rules] }));
      if (ps.rules.some((r) => !cols.includes(r.field))) setCols((c) => [...ps.rules.map((r) => r.field).filter((f) => !c.includes(f)), ...c]);
    }
  };
  const toggleKind = (k: Screen["kinds"][number]) => setScreen((s) => ({ ...s, kinds: s.kinds.includes(k) ? s.kinds.filter((x) => x !== k) : [...s.kinds, k] }));
  const addFacet = (key: "sectors" | "industries" | "exchanges" | "countries", v: string) => v && setScreen((s) => ({ ...s, [key]: s[key].includes(v) ? s[key] : [...s[key], v] }));
  const dropFacet = (key: "sectors" | "industries" | "exchanges" | "countries", v: string) => setScreen((s) => ({ ...s, [key]: s[key].filter((x) => x !== v) }));
  const facets = useMemo(() => ({ sec: facetValues(rows, "sec"), ind: facetValues(rows, "ind"), ex: facetValues(rows, "ex"), co: facetValues(rows, "co") }), [rows]);

  // The virtual list and keyboard.
  const narrow = useNarrow();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [cursor, setCursor] = useState(0);
  const h = narrow ? CARD_H : ROW_H;
  const win = windowRows(shown.length, top, VIEW_H, h);
  useEffect(() => {
    setCursor(0);
    if (box.current) box.current.scrollTop = 0;
    setTop(0);
  }, [screen, sort]);
  const move = (to: number) => {
    const i = Math.max(0, Math.min(shown.length - 1, to));
    setCursor(i);
    const el = box.current;
    if (!el) return;
    if (i * h < el.scrollTop) el.scrollTop = i * h;
    else if ((i + 1) * h > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * h - el.clientHeight;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const page = Math.max(1, Math.floor(VIEW_H / h) - 1);
    if (e.key === "ArrowDown" || e.key === "j") move(cursor + 1);
    else if (e.key === "ArrowUp" || e.key === "k") move(cursor - 1);
    else if (e.key === "PageDown") move(cursor + page);
    else if (e.key === "PageUp") move(cursor - page);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(shown.length - 1);
    else if (e.key === "Enter" && shown[cursor]) onOpen(shown[cursor]);
    else return;
    e.preventDefault();
  };
  const setSortKey = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "symbol" || key === "name" || key === "earningsIn" || key === "off52" ? 1 : -1 }));

  if (!load) return <section className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">Loading every instrument the site carries…</section>;
  if (!snap) return <section className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-down">The every-instrument list could not be read: {"unavailable" in load ? load.unavailable : DASH}</section>;

  // Fixed tracks: every row is its own grid, so flexible tracks would size each row differently.
  const grid = `10rem 17rem 6.5rem 4.5rem ${colsShown.map(() => "7rem").join(" ")}`;
  const hiddenCols = cols.filter((c) => !colsShown.includes(c));
  const chips: Array<{ key: string; text: string; drop: () => void }> = [
    ...screen.kinds.map((k) => ({ key: `k:${k}`, text: KINDS.find((x) => x.id === k)?.label ?? k, drop: () => toggleKind(k) })),
    ...screen.rules.map((r) => ({ key: `r:${r.field}`, text: ruleWords(r), drop: () => setScreen((s) => ({ ...s, rules: s.rules.filter((x) => x.field !== r.field) })) })),
    ...screen.sectors.map((v) => ({ key: `s:${v}`, text: `Sector: ${v}`, drop: () => dropFacet("sectors", v) })),
    ...screen.industries.map((v) => ({ key: `i:${v}`, text: `Industry: ${v}`, drop: () => dropFacet("industries", v) })),
    ...screen.exchanges.map((v) => ({ key: `e:${v}`, text: `Exchange: ${v}`, drop: () => dropFacet("exchanges", v) })),
    ...screen.countries.map((v) => ({ key: `c:${v}`, text: `Country: ${v}`, drop: () => dropFacet("countries", v) })),
    ...(screen.q ? [{ key: "q", text: `Name or symbol: ${screen.q}`, drop: () => setScreen((s) => ({ ...s, q: "" })) }] : []),
  ];
  const sel = "min-h-9 rounded-md border border-border bg-surface px-2 text-xs";
  const pill = (on: boolean) => `min-h-11 shrink-0 rounded-full border px-3 text-xs ${on ? "border-primary text-primary" : "border-border text-muted"}`;
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : DASH);

  return (
    <section className="rounded-xl border border-border bg-surface" aria-label="Screen every instrument">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Screen everything: will the price go up or down?</h2>
          <span className="font-mono text-xs text-muted">showing {shown.length.toLocaleString("en-US")} of {rows.length.toLocaleString("en-US")} · scan close {snap.day ?? DASH}</span>
        </div>
        <div className="mt-2" role="status">
          {/* The shared answer line: no direction is shown (no screen has passed a test for up or down), the badge
              follows the screens in use, and the headline and detail are leadAnswer's own words. */}
          <AnswerLine
            trust={active.some((x) => x.trust === "passed" || x.trust === "part" || x.trust === "size-only") ? "passed" : active.some((x) => x.trust === "failed") ? "no edge" : "untested"}
            sentence={<span className={`font-medium ${toneClass(lead.tone)}`}>{lead.headline}</span>}
            extra={lead.detail}
            source="the daily scan"
            asOf={snap.day ? `the ${snap.day} close` : null}
          />
        </div>

        <div className="mt-2 flex gap-1.5 overflow-x-auto" role="group" aria-label="Kinds of instrument">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={screen.kinds.includes(k.id)} onClick={() => toggleKind(k.id)} className={pill(screen.kinds.includes(k.id))} title={k.plain}>
              {k.label} <span className="text-muted">{(kindCount[k.id] ?? 0).toLocaleString("en-US")}</span>
            </button>
          ))}
        </div>

        <div className="mt-2" role="group" aria-label="Ready-made screens, with how far each has been tested">
          <p className="text-xs text-muted">Ready-made screens, each with how far its rule has been tested:</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {trusted.map((t) => {
              const on = active.some((a) => a.preset.id === t.preset.id);
              // A screen resting on a field no row has yet can only return nothing: it is greyed and says why.
              const missing = presetEmptyFields(t.preset, cover);
              return (
                <button key={t.preset.id} type="button" aria-pressed={on} disabled={missing.length > 0 && !on} onClick={() => applyPreset(t.preset)} className={`min-h-11 rounded-lg border px-2.5 py-1 text-left text-xs disabled:opacity-60 ${on ? "border-primary" : "border-border"}`} title={`${missing.length ? `Not usable yet: no stock has ${missing.join(" or ")} stored. ` : ""}${t.preset.note}${t.preset.registerId ? ` Register ${t.preset.registerId}.` : ""}`}>
                  <span className="font-medium">{t.preset.label}</span>
                  {missing.length > 0 && <span className="block text-[11px] text-muted">no stock has {missing[0]} stored yet</span>}
                  <span className={`block text-[11px] ${toneClass(TRUST_TONE[t.trust])}`}>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {chips.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Filters on">
            {chips.map((c) => (
              <span key={c.key} className="inline-flex items-center rounded-full border border-primary/50 text-xs text-primary">
                <span className="px-2.5 py-1">{c.text}</span>
                <button type="button" onClick={c.drop} aria-label={`Remove ${c.text}`} className="min-h-8 px-2 text-muted hover:text-fg">×</button>
              </span>
            ))}
            <button type="button" onClick={() => setScreen(EMPTY_SCREEN)} className="min-h-8 rounded-full border border-border px-3 text-xs text-muted">Clear all</button>
          </div>
        )}

        <Fold summary="Add a filter" hint="any figure, min and max; all must hold" className="mt-2" inset>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <select aria-label="Figure" value={field} onChange={(e) => setField(e.target.value as FieldId)} className={sel}>
              {[...new Set(FIELDS.map((f) => f.group))].map((g) => (
                <optgroup key={g} label={g}>
                  {FIELDS.filter((f) => f.group === g).map((f) => (
                    <option key={f.id} value={f.id} disabled={cover[f.id] === 0}>{f.label} ({cover[f.id].toLocaleString("en-US")} have it)</option>
                  ))}
                </optgroup>
              ))}
            </select>
            {def.unit === "flag" ? (
              <select aria-label="Yes or no" value={lo || "yes"} onChange={(e) => setLo(e.target.value)} className={sel}>
                <option value="yes">yes</option>
                <option value="no">no</option>
              </select>
            ) : (
              <>
                <label className="inline-flex items-center gap-1">at least <input aria-label={`${def.label} at least`} inputMode="decimal" value={lo} onChange={(e) => setLo(e.target.value)} className={`${sel} w-20`} placeholder={def.unit === "pct" || def.unit === "rank" ? "%" : ""} /></label>
                <label className="inline-flex items-center gap-1">at most <input aria-label={`${def.label} at most`} inputMode="decimal" value={hi} onChange={(e) => setHi(e.target.value)} className={`${sel} w-20`} placeholder={def.unit === "pct" || def.unit === "rank" ? "%" : ""} /></label>
              </>
            )}
            <button type="button" onClick={addRule} className="min-h-9 rounded-full border border-primary/50 px-3 text-primary">Add</button>
          </div>
          <p className="mt-1 text-[11px] text-muted">{def.hover} Percentages are typed as percent (5 means 5%). A row without the figure is left out by a filter on it.</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <input aria-label="Name or symbol contains" placeholder="Name or symbol" value={screen.q} onChange={(e) => setScreen((s) => ({ ...s, q: e.target.value.slice(0, 40) }))} className={`${sel} w-36`} />
            {([["sectors", "Sector or group", facets.sec], ["industries", "Industry", facets.ind], ["exchanges", "Exchange", facets.ex], ["countries", "Country", facets.co]] as const).map(([key, label, list]) => (
              <select key={key} aria-label={label} value="" onChange={(e) => addFacet(key, e.target.value)} className={`${sel} max-w-[12rem]`}>
                <option value="">{label}…</option>
                {list.slice(0, 300).map((v) => <option key={v.value} value={v.value}>{v.value} ({v.n})</option>)}
              </select>
            ))}
          </div>
        </Fold>

        <Fold summary="Columns, save, share, download" hint="kept in this browser" className="mt-2" inset>
          <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <label key={f.id} className={`inline-flex min-h-8 items-center gap-2 ${cover[f.id] === 0 ? "text-muted" : ""}`} title={f.missing ?? f.hover}>
                <input type="checkbox" checked={cols.includes(f.id)} disabled={cover[f.id] === 0} onChange={() => setCols((c) => (c.includes(f.id) ? c.filter((x) => x !== f.id) : [...c, f.id]))} />
                {f.label} <span className="text-muted">{cover[f.id] === 0 ? (f.missing ? "not stored" : "none today") : cover[f.id].toLocaleString("en-US")}</span>
              </label>
            ))}
          </div>
          {hiddenCols.length > 0 && <p className="mt-1 text-[11px] text-muted">Hidden because no row shown has it: {hiddenCols.map((c) => FIELD_BY_ID[c].label.toLowerCase()).join(", ")}.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <input aria-label="Name for this screen" placeholder="Name this screen" value={name} onChange={(e) => setName(e.target.value)} className={`${sel} w-40`} />
            <button type="button" disabled={!name.trim()} onClick={saveScreen} className="min-h-9 rounded-full border border-border px-3 disabled:opacity-50">Save screen</button>
            <button type="button" onClick={share} className="min-h-9 rounded-full border border-border px-3">{copied ? "Link copied" : "Copy a link to this screen"}</button>
            <button type="button" disabled={!shown.length} onClick={() => download(`screen-${snap.day ?? "now"}.csv`, screenCsv(shown, colsShown, value))} className="min-h-9 rounded-full border border-primary/50 px-3 text-primary disabled:opacity-50">Download these {shown.length.toLocaleString("en-US")} (CSV)</button>
          </div>
          <p className="mt-1 text-[11px] text-muted">The CSV holds the rows and columns shown, with stored figures only (the live price is not in it). Saving keeps the screen and who matched it today, so Screen history below can show what they did next.</p>
        </Fold>
      </div>

      {/* The list: a table on wide screens, cards on a phone. Only the rows in view are drawn, so 10,000 rows stay smooth. */}
      <div
        ref={box}
        tabIndex={0}
        role="grid"
        aria-label={`Instruments, ${shown.length} rows. Arrow keys move, Enter opens.`}
        aria-rowcount={shown.length}
        onKeyDown={onKey}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
        className="relative overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        style={{ maxHeight: VIEW_H }}
      >
        {!narrow && (
          <div role="row" className="sticky top-0 z-10 grid min-w-max gap-2 border-b border-border bg-surface px-3 py-1.5 text-left text-xs text-muted" style={{ gridTemplateColumns: grid }}>
            <span role="columnheader" title="The plain answer for this row, and what test it rests on">Up or down?</span>
            <span role="columnheader"><button type="button" className="text-left hover:text-fg" onClick={() => setSortKey("symbol")}>Name{sort.key === "symbol" ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button></span>
            <span role="columnheader" title="From the shared price stream while the row is on screen">Price now</span>
            <span role="columnheader" title="Today's change from the stream (coins: 24 hours)">Today</span>
            {colsShown.map((c) => (
              <span key={c} role="columnheader">
                <button type="button" className="text-left hover:text-fg" title={`${FIELD_BY_ID[c].hover} Click to sort.`} onClick={() => setSortKey(c)}>
                  {FIELD_BY_ID[c].label}{sort.key === c ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                </button>
              </span>
            ))}
          </div>
        )}
        <div style={{ height: win.before }} />
        {shown.slice(win.start, win.end).map((r, j) => {
          const i = win.start + j;
          const ans = rowAnswer(value(r, "squeezeStage"), value(r, "earningsIn"), value(r, "moveSize"), verdicts);
          const focus = i === cursor;
          const nameCell = (
            <button type="button" tabIndex={-1} onClick={() => onOpen(r)} className="block w-full min-w-0 truncate text-left" title={`${r.n}${r.sec ? ` · ${r.sec}` : ""}${r.ind ? ` · ${r.ind}` : ""}${r.ex ? ` · ${r.ex}` : ""}. Open the chart.`}>
              <span className="font-mono font-semibold">{r.s}</span> <span className="text-muted">{r.n}</span>
            </button>
          );
          if (narrow) {
            return (
              <div key={`${r.pk}:${r.id ?? r.s}`} role="row" aria-rowindex={i + 1} aria-selected={focus} onClick={() => setCursor(i)} className={`overflow-hidden border-b border-border px-3 py-2 text-xs ${focus ? "bg-surface-2" : ""}`} style={{ height: CARD_H }}>
                <div role="cell">
                <p className={`font-medium ${toneClass(ans.tone)}`} title={ans.why}>{ans.text}</p>
                <div className="mt-0.5 flex items-baseline justify-between gap-2">
                  <span className="min-w-0 flex-1">{nameCell}</span>
                  <span className="shrink-0 text-right"><LiveQuote id={streamId(r)} kind={liveKind(r)} prefix={r.pk === "equity" ? "$" : ""} showAge={false} className="text-xs" /> <LiveChange row={r} /></span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-muted">
                  {colsShown.slice(0, 6).map((c) => `${FIELD_BY_ID[c].label} ${formatValue(value(r, c), FIELD_BY_ID[c].unit)}`).join(" · ") || (r.sec || KINDS.find((k) => k.id === r.k)?.label)}
                </p>
                </div>
              </div>
            );
          }
          return (
            <div key={`${r.pk}:${r.id ?? r.s}`} role="row" aria-rowindex={i + 1} aria-selected={focus} onClick={() => setCursor(i)} className={`grid min-w-max items-center gap-2 border-b border-border px-3 text-xs ${focus ? "bg-surface-2" : "hover:bg-surface-2"}`} style={{ gridTemplateColumns: grid, height: ROW_H }}>
              <span role="gridcell" className={`truncate ${toneClass(ans.tone)}`} title={ans.why}>{ans.text}</span>
              <span role="gridcell" className="min-w-0 overflow-hidden">{nameCell}</span>
              <span role="gridcell"><LiveQuote id={streamId(r)} kind={liveKind(r)} prefix={r.pk === "equity" ? "$" : ""} showAge={false} className="text-xs" /></span>
              <span role="gridcell"><LiveChange row={r} /></span>
              {colsShown.map((c) => {
                const v = value(r, c);
                const u = FIELD_BY_ID[c].unit;
                return <span key={c} role="gridcell" className={`font-mono tabular-nums ${u === "pct" ? signTone(v) : ""}`}>{formatValue(v, u)}</span>;
              })}
            </div>
          );
        })}
        <div style={{ height: win.after }} />
        {!shown.length && <p className="px-4 py-6 text-sm text-muted">Nothing matches every filter. Remove one of the chips above.</p>}
      </div>

      <div className="border-t border-border px-4 py-2 text-[11px] text-muted">
        Price now and Today come from the live stream for the rows on screen (a dash until a tick arrives). Every other figure is stored, as of the time below. Arrow keys move through the list, Enter opens a chart. Nothing here is advice.
      </div>

      <div className="border-t border-border px-4 py-3">
        <Fold summary="Screen history" hint="what a saved screen's members did afterwards" inset>
          {!saved.length && <p className="text-xs text-muted">No screen saved in this browser yet. Name one above and save it; its members and their closes are kept, and this shows how they moved since.</p>}
          <ul className="space-y-2 text-xs">
            {saved.map((s) => {
              const o = outcomes[s.name];
              const res = o && o !== "busy" ? savedOutcome(s.members, new Map(Object.entries(o.closes)), o.day, o.all) : null;
              return (
                <li key={s.name} className="rounded-md border border-border p-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-muted">saved {s.savedAt.slice(0, 10)}{s.day ? ` (scan close ${s.day})` : ""} · {s.members.length} members</span>
                    <button type="button" onClick={() => openSaved(s)} className="min-h-8 rounded-full border border-border px-2.5">Open</button>
                    <button type="button" onClick={() => checkSaved(s)} className="min-h-8 rounded-full border border-border px-2.5">{o === "busy" ? "Reading…" : "How did they do?"}</button>
                    <button type="button" onClick={() => keep(saved.filter((x) => x.name !== s.name))} aria-label={`Delete saved screen ${s.name}`} className="min-h-8 px-2 text-muted">×</button>
                  </div>
                  {res && (
                    <p className="mt-1 text-muted">
                      {res.priced
                        ? `From the ${s.day ?? "saved"} close to the ${res.day ?? DASH} close: ${res.up} of ${res.priced} rose; average ${formatValue(res.avg, "pct")}${res.allN ? `, against ${formatValue(res.allAvg, "pct")} for all ${res.allN.toLocaleString("en-US")} scanned stocks` : ""}. Best ${res.best.map(([x, m]) => `${x} ${formatValue(m, "pct")}`).join(", ") || DASH}; worst ${res.worst.map(([x, m]) => `${x} ${formatValue(m, "pct")}`).join(", ") || DASH}. A raw record of one screen, not a test: it proves nothing either way.`
                        : `No stored close to compare yet (members need a scanned close on the saved day and a newer one${res.day && res.day === s.day ? "; no newer scan yet" : ""}). Coins, currencies, futures and stocks under $1B are not in the nightly scan.`}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </Fold>
        <Fold summary="Where the figures come from" hint={`snapshot ${time(snap.builtAt)}${ms != null ? `, loaded in ${(ms / 1000).toFixed(2)} s` : ""}`} className="mt-2" inset>
          <ul className="space-y-0.5 text-xs text-muted">
            {snap.sources.map((s, i) => (
              <li key={i}><strong className="text-fg">{s.label}</strong>: {s.rows.toLocaleString("en-US")} rows{s.asOf ? `, as of ${s.asOf.length > 10 ? time(s.asOf) : s.asOf}` : ""}{s.note ? ` (${s.note})` : ""}.</li>
            ))}
            {FIELDS.filter((f) => f.from === "none").map((f) => <li key={f.id}><strong className="text-fg">{f.label}</strong>: {DASH} ({f.missing})</li>)}
            <li>Signals leaning up or down, squeeze stage and new-share sales come from the site's Explosive and Under $10 lists, read on this page.</li>
            <li>The snapshot is rebuilt at most every 20 minutes ({snap.from === "built" ? `built for this visit in ${(snap.buildMs / 1000).toFixed(1)} s` : `served from the ${snap.from === "kept" ? "stored" : "in-memory"} copy`}).</li>
          </ul>
        </Fold>
      </div>
    </section>
  );
}
