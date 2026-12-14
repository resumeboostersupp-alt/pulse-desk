import type { ReactNode } from "react";
import { day, tone } from "@/components/feed-panel";
import type { CommoditiesView } from "@/lib/commodities.functions";
import type { CommodityDef } from "@/lib/outside/commodities";
import { DATAMART_GUIDE, basisCentsLb, basisFuture, type SteerPrice } from "@/lib/mars-cash";
import type { Curve } from "@/lib/outside/commodities";
import { Fold } from "@/components/ui/fold";
import { signedMinus } from "@/lib/signed-text";

// USDA cash prices beside the livestock and dairy futures (2026-12-07), from the keyless USDA AMS Livestock Mandatory
// Reporting data mart (mars-cash.ts). Context only: no lean, no score.

const DASH = "–";
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const money = (x: number | null | undefined, d = 2) => (ok(x) ? `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}` : DASH);
const signedCents = (x: number | null) => (ok(x) ? `${signedMinus(x, 2)}¢` : DASH);
const head = (n: number | null | undefined) => (ok(n) ? `${Math.round(n).toLocaleString("en-US")} head` : null);
const ext = { target: "_blank", rel: "noreferrer", className: "underline underline-offset-2" } as const;

/** Cards that show a USDA cash line. */
export const CASH_CARDS = new Set(["LE", "GF", "HE", "DC"]);

type Future = { price: number | null; asOf: number | null };

/**
 * Cash minus the nearest unexpired contract month on the curve, named (basisFuture, mars-cash.ts). Yahoo's continuous
 * symbol is used only when no curve month answered, and then said to be an unnamed front month.
 */
function Basis({ cash, future, def, curve }: { cash: number | null | undefined; future: Future; def: CommodityDef; curve: Curve | null | undefined }) {
  const f = basisFuture(def.id, curve, future, Date.now());
  const b = basisCentsLb(cash, f?.price ?? null, def.unit);
  return (
    <span className="block text-xs text-muted" suppressHydrationWarning>
      Cash − {f?.named ? `${f.label} future` : "front-month future"} <span className={`font-mono ${tone(b)}`}>{signedCents(b)}</span> a pound
      {f ? ` (${f.named ? "" : `${f.label}; `}future's close ${f.asOf ? day(new Date(f.asOf).toISOString()) : DASH}${f.named ? `, ${f.price.toFixed(def.dp)}` : ""})` : ""}
    </span>
  );
}

function Steers({ label, s, slug }: { label: string; s: SteerPrice | null; slug: string }) {
  return (
    <>
      <span className="text-muted">{label}: </span>
      <span className="font-mono font-medium">{s ? money(s.price) : DASH}</span>
      <span className="text-muted"> per cwt live</span>
      <span className="block text-[11px] text-muted">
        {s ? [head(s.head), ok(s.lo) && ok(s.hi) ? `range ${money(s.lo)} to ${money(s.hi)}` : null, `USDA ${slug}, report ${day(s.date)}`].filter(Boolean).join(", ") : `USDA ${slug}: no figure in the last read`}
      </span>
    </>
  );
}

/** The cash-price lines on the live cattle, feeder cattle, lean hog and Class III milk cards. */
export function CashPrices({ def, v, future }: { def: CommodityDef; v: CommoditiesView; future: Future }) {
  const curve = v.curves?.data?.[def.id] ?? null;
  const feed = v.cash;
  const d = feed?.data ?? null;
  const note = !feed ? "not read yet" : feed.note ?? (feed.readAt ? null : "not read yet");
  let body: ReactNode = null;
  if (def.id === "GF") {
    body = <p className="text-xs text-muted">No feeder cattle cash price: the USDA data mart this site reads carries no feeder cattle report.</p>;
  } else if (!d) {
    body = <p className="text-xs text-muted">{DASH} {note ?? ""}</p>;
  } else if (def.id === "LE") {
    body = (
      <ul className="space-y-1.5 text-sm">
        <li>
          <Steers label="5-area steers, last week" s={d.steersWeek} slug="LM_CT150" />
          <Basis cash={d.steersWeek?.price} future={future} def={def} curve={curve} />
        </li>
        <li>
          <Steers label="5-area steers, latest day" s={d.steersDay} slug="LM_CT100" />
        </li>
        <li>
          <span className="text-muted">Boxed beef cutout, Choice / Select: </span>
          <span className="font-mono font-medium">{money(d.beef?.choice)} / {money(d.beef?.select)}</span>
          <span className="text-muted"> per cwt</span>
          <span className="block text-[11px] text-muted">{d.beef ? `600-900 lb carcasses, USDA LM_XB403, ${day(d.beef.date)}. Wholesale beef, not cattle: no basis.` : "USDA LM_XB403: no figure in the last read"}</span>
        </li>
      </ul>
    );
  } else if (def.id === "HE") {
    const h = d.hogs;
    body = (
      <ul className="space-y-1.5 text-sm">
        <li>
          <span className="text-muted">Two-day lean hog price: </span>
          <span className="font-mono font-medium">{h ? money(h.price) : DASH}</span>
          <span className="text-muted"> per cwt carcass</span>
          <span className="block text-[11px] text-muted">
            {h ? `${head(h.head)} slaughtered ${h.slaughterDays.map((x) => day(x)).join(" and ")}, USDA LM_HG201 (report ${day(h.date)}). Negotiated and formula-priced barrows and gilts, weighted by carcass pounds: the shape of the CME Lean Hog Index the future settles to, computed here, not CME's figure.` : "USDA LM_HG201: no figure in the last read"}
          </span>
          <Basis cash={h?.price} future={future} def={def} curve={curve} />
        </li>
        <li>
          <span className="text-muted">Pork cutout: </span>
          <span className="font-mono font-medium">{money(d.pork?.carcass)}</span>
          <span className="text-muted"> per cwt</span>
          <span className="block text-[11px] text-muted">{d.pork ? `USDA LM_PK602, ${day(d.pork.date)}. Wholesale pork, not hogs: no basis.` : "USDA LM_PK602: no figure in the last read"}</span>
        </li>
      </ul>
    );
  } else if (def.id === "DC") {
    const m = d.dairy;
    body = m ? (
      <div className="text-sm">
        <p className="grid grid-cols-2 gap-x-3 gap-y-0.5">
          <span><span className="text-muted">Cheddar blocks </span><span className="font-mono">{money(m.cheese, 4)}</span></span>
          <span><span className="text-muted">Butter </span><span className="font-mono">{money(m.butter, 4)}</span></span>
          <span><span className="text-muted">Dry whey </span><span className="font-mono">{money(m.whey, 4)}</span></span>
          <span><span className="text-muted">Nonfat dry milk </span><span className="font-mono">{money(m.nfdm, 4)}</span></span>
        </p>
        <p className="text-[11px] text-muted">
          A pound, week ending {day(m.week)}, USDA National Dairy Products Sales Report. USDA sets the Class III milk price from these by a formula; that formula is not worked here, so no basis is shown.
        </p>
      </div>
    ) : (
      <p className="text-xs text-muted">{DASH} USDA dairy products report: no figure in the last read</p>
    );
  }
  return (
    <section>
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Cash market (USDA)</h4>
      <div className="mt-1">{body}</div>
      {(def.id === "LE" || def.id === "HE") && d && (
        <>
        <Fold summary="How this is worked out" hint="units, which future is used and the source" className="mt-2" inset>
        <p className="text-[11px] text-muted">
          USDA quotes dollars per hundredweight (100 lb), which is the same number as cents a pound, the futures&apos; unit, so the basis is the cash figure minus the future&apos;s last close as they stand. The future is the nearest contract month that has not expired (lean hogs stop trading on the 10th business day of the month, live cattle on the last), named beside the figure; it meets cash only near expiry, so a gap is normal. Source: USDA AMS Livestock Mandatory Reporting (<a href={DATAMART_GUIDE} {...ext}>data mart</a>).
        </p>
        </Fold>
        <p className="mt-1 text-[11px] text-muted">Context only, in no score.</p>
        </>
      )}
    </section>
  );
}
