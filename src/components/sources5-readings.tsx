// Sources round 5 (2026-12-20): the new readings, each with its source and read time, on the tab it feeds. A reader
// whose key is not saved shows nothing here (Data status names the key to save), so no page grows words it cannot fill.
// Context only: none of these feeds a score or a BUY.
import { useServerFn } from "@tanstack/react-start";
import { Block, SourceLine, day, fixed, useFeed, when } from "@/components/feed-bits";
import { loadSources5View, type Sources5View } from "@/lib/sources5.functions";
import { expectedCadenceMs } from "@/lib/feed-classes";
import { s5ById } from "@/lib/sources5/catalog";

function useS5(): Sources5View | null | undefined {
  const read = useServerFn(loadSources5View);
  return useFeed<Sources5View>(read, 15 * 60_000);
}
const credit = (id: string) => s5ById(id)?.credit ?? s5ById(id)?.name ?? id;

/** Hazards: fire detections (NASA FIRMS) and PM2.5 (OpenAQ) near the followed cities. */
export function FiresAndAir() {
  const v = useS5();
  if (!v) return null;
  const f = v.fires.data;
  const air = (v.air.data ?? []).filter((r) => r.pm25 != null);
  return (
    <>
      {f ? (
        <Block title="Satellite fire detections, last day (NASA FIRMS)">
          <p className="text-sm">
            <span className="font-mono">{f.total.toLocaleString("en-US")}</span> detections over the lower 48 states, <span className="font-mono">{f.high.toLocaleString("en-US")}</span> high confidence{f.newestDate ? <span className="text-xs text-muted"> (newest pass {day(f.newestDate)})</span> : null}.
          </p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {f.cities.filter((c) => c.within100km > 0).map((c) => (
              <li key={c.city}>{c.name}: <span className="font-mono">{c.within100km}</span> within 100 km, nearest <span className="font-mono">{c.nearestKm}</span> km{c.maxFrp != null ? <span className="text-muted">; largest {fixed(c.maxFrp, 0)} MW</span> : null}</li>
            ))}
            {f.cities.every((c) => c.within100km === 0) ? <li className="text-muted">None within 100 km of a followed city.</li> : null}
          </ul>
          <p className="mt-1 text-xs text-muted">A detection is a hot spot seen from orbit, not a confirmed wildfire: farm burns and flares count too.</p>
          <SourceLine source={credit("nasa-firms")} href="https://firms.modaps.eosdis.nasa.gov/" readAt={v.fires.readAt} every={expectedCadenceMs("feed:s5-firms")} note={v.fires.note} />
        </Block>
      ) : null}
      {air.length ? (
        <Block title="Air quality now, PM2.5 near the followed cities (OpenAQ)">
          <ul className="space-y-0.5 text-sm">
            {air.map((r) => (
              <li key={r.city}>{r.name}: <span className="font-mono">{fixed(r.pm25, 1)}</span> µg/m³ <span className="text-xs text-muted">at {r.station}{r.provider ? ` (${r.provider})` : ""}, {fixed(r.distanceKm, 0)} km away, measured {when(r.measuredAt)}</span></li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">One monitor's latest hourly reading, not the official daily AQI.</p>
          <SourceLine source={credit("openaq")} href="https://openaq.org/" readAt={v.air.readAt} every={expectedCadenceMs("feed:s5-openaq")} note={v.air.note} />
        </Block>
      ) : null}
    </>
  );
}

/** Catalysts: new federal dockets whose case name carries a followed company's exact legal name (CourtListener). */
export function CourtDockets() {
  const v = useS5();
  const rows = v?.dockets.data ?? [];
  if (!v || v.dockets.off || !v.dockets.readAt) return null;
  return (
    <div className="border-t border-border px-4 py-3 text-sm sm:px-5">
      <p className="font-medium">New federal court dockets naming a followed company</p>
      {rows.length ? (
        <ul className="mt-1 space-y-0.5 text-xs">
          {rows.slice(0, 25).map((d) => (
            <li key={d.id}>
              <span className="font-mono">{d.filed}</span> <span className="font-medium">{d.symbol}</span> {d.url ? <a className="underline" href={d.url} target="_blank" rel="noreferrer">{d.caseName}</a> : d.caseName}
              <span className="text-muted">{d.court ? ` · ${d.court}` : ""}{d.docketNumber ? ` · ${d.docketNumber}` : ""}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-xs text-muted">None filed in the last 3 days under an exact company name.</p>}
      <p className="mt-1 text-xs text-muted">Matched on the exact legal name only, so a case filed under a subsidiary's name is missed. Context: a docket is a filing, not an outcome.</p>
      <SourceLine source={credit("courtlistener")} href="https://www.courtlistener.com/" readAt={v.dockets.readAt} every={expectedCadenceMs("feed:s5-courtlistener")} note={v.dockets.note} />
    </div>
  );
}

/** Sources page: what OpenFIGI says about the symbols the Screener leaves out. */
export function OpenFigiLine() {
  const v = useS5();
  const s = v?.figi.data;
  if (!v || !s || !s.asked) return null;
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">
      <h2 className="text-sm font-medium">Left-out symbols, checked against OpenFIGI</h2>
      <p className="mt-1">
        Of <span className="font-mono">{s.asked}</span> US symbols the price stores hold but the Screener leaves out: <span className="font-mono">{s.trades}</span> still have a live identifier as a share, <span className="font-mono">{s.otherType}</span> are a unit, warrant, right or preferred, and <span className="font-mono">{s.notFound}</span> have no identifier (gone).
        {s.joins.length ? <> <span className="font-mono">{s.joins.length}</span> pairs share one share class: {s.joins.slice(0, 5).map((j) => j.symbols.join(" = ")).join(", ")}.</> : null}
      </p>
      {s.examples.length ? <p className="mt-1 text-xs text-muted">Still identified: {s.examples.map((e) => `${e.symbol}${e.name ? ` (${e.name})` : ""}`).join(", ")}. A name unlike the ticker's old company usually means a rename.</p> : null}
      <SourceLine source={credit("openfigi")} href="https://www.openfigi.com/" readAt={v.figi.readAt} every={expectedCadenceMs("feed:s5-openfigi")} note={v.figi.note} />
    </section>
  );
}
