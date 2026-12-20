import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Block, Empty, FeedCard, SourceLine, day, fixed, ok, useFeed, when } from "@/components/feed-bits";
import { loadHazardsView, type HazardsView } from "@/lib/hazards.functions";
import { FEMA_CITATION, FEMA_PAGE, SPC_PAGE, SWPC_PAGE, USGS_PAGE, type StormDay } from "@/lib/outside/hazard-feeds";
import { expectedCadenceMs } from "@/lib/feed-classes";
import { FiresAndAir } from "@/components/sources5-readings";

function StormLine({ label, d }: { label: string; d: StormDay | null }) {
  if (!d) return <p className="text-sm text-muted">{label}: no reports read.</p>;
  return (
    <p className="text-sm">
      {label}: <span className="font-mono">{d.tornado}</span> tornado, <span className="font-mono">{d.wind}</span> wind and <span className="font-mono">{d.hail}</span> hail reports
      {d.byState.length ? <span className="text-xs text-muted"> · most in {d.byState.slice(0, 3).map((s) => `${s.state} (${s.n})`).join(", ")}</span> : null}
    </p>
  );
}

function Storms({ v }: { v: HazardsView }) {
  const tornadoes = [...(v.stormsToday?.reports ?? []), ...(v.stormsYesterday?.reports ?? [])].filter((r) => r.kind === "tornado");
  return (
    <Block title="Storm reports (Storm Prediction Center)">
      <StormLine label="Today" d={v.stormsToday} />
      <StormLine label="Yesterday" d={v.stormsYesterday} />
      {tornadoes.length > 0 && (
        <Fold summary="Tornado reports" hint={`${tornadoes.length} today and yesterday`} className="mt-2" inset>
          <ul className="space-y-1 px-3 pb-3 text-xs">
            {tornadoes.slice(0, 30).map((r, i) => (
              <li key={i}>
                <span className="font-mono">{r.time}</span> {r.location}, {r.county} County, {r.state}
                {r.magnitude ? ` (${r.magnitude})` : ""}. <span className="text-muted">{r.comments}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <p className="mt-1 text-xs text-muted">Preliminary reports, not confirmed counts: one storm can be reported more than once. The report day runs 12:00 to 11:59 UTC.</p>
      <SourceLine source="NOAA Storm Prediction Center" href={SPC_PAGE} readAt={v.meta.stormsToday.readAt} every={expectedCadenceMs("hazards:spc-today")} note={v.meta.stormsToday.note ?? v.meta.stormsYesterday.note} />
    </Block>
  );
}

function Space({ v }: { v: HazardsView }) {
  const kp = v.kp;
  const fl = v.flares;
  return (
    <Block title="Space weather (NOAA Space Weather Prediction Center)">
      <p className="text-sm">
        Planetary Kp index now <span className="font-mono">{fixed(kp?.latest?.kp, 2)}</span>
        {kp?.latest ? <span className="text-xs text-muted"> ({when(kp.latest.time)})</span> : null}; highest in the last 24 hours <span className="font-mono">{fixed(kp?.max24h, 2)}</span>, in 7 days{" "}
        <span className="font-mono">{fixed(kp?.max7d, 2)}</span>. {kp?.storm ? <span className="font-semibold">Geomagnetic storm level reached in the last day: {kp.storm}.</span> : "No geomagnetic storm (Kp 5 or more) in the last day."}
      </p>
      <p className="text-sm">
        Solar flares in the last 7 days: <span className="font-mono">{fl ? fl.count.x : "–"}</span> X-class, <span className="font-mono">{fl ? fl.count.m : "–"}</span> M-class, <span className="font-mono">{fl ? fl.count.c : "–"}</span> C-class
        {fl?.biggest ? <>; biggest {fl.biggest.cls} at {when(fl.biggest.peak ?? fl.biggest.begin)}</> : null}.
      </p>
      <p className="text-xs text-muted">Kp runs 0 to 9 (5 and up is a storm, G1 to G5). Flare classes rise tenfold per letter: C, M, X.</p>
      <SourceLine source="NOAA SWPC" href={SWPC_PAGE} readAt={v.meta.kp.readAt} every={expectedCadenceMs("hazards:swpc-kp")} note={v.meta.kp.note ?? v.meta.flares.note} />
    </Block>
  );
}

function Quakes({ v }: { v: HazardsView }) {
  const q = v.quakes;
  return (
    <Block title="Earthquakes, magnitude 4.5 and up, last 7 days (USGS)">
      {q ? (
        <>
          <p className="text-sm">
            <span className="font-mono">{q.count}</span> quakes; <span className="font-mono">{q.m6}</span> at 6 or more and <span className="font-mono">{q.m7}</span> at 7 or more.
            {q.biggest ? <> Biggest: M{fixed(q.biggest.mag, 1)} {q.biggest.place}, {when(q.biggest.time)}.</> : null}
          </p>
          {q.list.length > 0 && (
            <Fold summary="The list, newest first" hint={`${Math.min(q.list.length, 60)} shown`} className="mt-2" inset>
              <div className="overflow-x-auto px-3 pb-3">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">When</th>
                      <th className="py-1 pr-2 text-right font-normal">Magnitude</th>
                      <th className="py-1 pr-2 font-normal">Where</th>
                      <th className="py-1 pr-2 text-right font-normal">Depth</th>
                      <th className="py-1 font-normal">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.list.map((e) => (
                      <tr key={e.id} className="border-t border-border">
                        <td className="py-1 pr-2 whitespace-nowrap">{when(e.time)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{fixed(e.mag, 1)}</td>
                        <td className="py-1 pr-2">{e.url ? <a href={e.url} className="underline underline-offset-2" target="_blank" rel="noreferrer">{e.place}</a> : e.place}</td>
                        <td className="py-1 pr-2 text-right font-mono">{ok(e.depthKm) ? `${Math.round(e.depthKm)} km` : "–"}</td>
                        <td className="py-1 text-muted">{[e.tsunami ? "tsunami flag" : "", e.alert ? `${e.alert} impact alert` : ""].filter(Boolean).join(", ") || "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">No earthquake list read.</p>
      )}
      <p className="text-xs text-muted">Magnitudes can be revised in the first hours after a quake.</p>
      <SourceLine source="USGS earthquake catalogue" href={USGS_PAGE} readAt={v.meta.quakes.readAt} every={expectedCadenceMs("hazards:usgs-events")} note={v.meta.quakes.note} />
    </Block>
  );
}

function Fema({ v }: { v: HazardsView }) {
  const f = v.fema;
  return (
    <Block title="Federal disaster declarations, last 60 days (FEMA)">
      {f ? (
        <>
          <p className="text-sm">
            <span className="font-mono">{f.total}</span> declarations since {day(f.since)}: <span className="font-mono">{f.byType.DR ?? 0}</span> major disasters, <span className="font-mono">{f.byType.EM ?? 0}</span> emergencies,{" "}
            <span className="font-mono">{f.byType.FM ?? 0}</span> fire management.
          </p>
          {f.declarations.length > 0 && (
            <Fold summary="Each declaration, newest first" hint={`${f.declarations.length} shown`} className="mt-2" inset>
              <ul className="space-y-1 px-3 pb-3 text-xs">
                {f.declarations.map((d) => (
                  <li key={d.id}>
                    <span className="font-mono">{d.id}</span> {day(d.declared)}: {d.typeName}, {d.state}, {d.incident.toLowerCase() || "incident"}
                    {d.title ? ` ("${d.title.toLowerCase()}")` : ""}; {d.areas} {d.areas === 1 ? "area" : "areas"}
                    {d.incidentBegin ? <span className="text-muted">; incident from {day(d.incidentBegin)}{d.incidentEnd ? ` to ${day(d.incidentEnd)}` : ""}</span> : null}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">No declarations read.</p>
      )}
      <SourceLine source="FEMA OpenFEMA" href={FEMA_PAGE} readAt={v.meta.fema.readAt} every={expectedCadenceMs("hazards:openfema")} note={v.meta.fema.note} extra={FEMA_CITATION} />
    </Block>
  );
}

/** Storm reports, space weather, earthquakes and federal disaster declarations. Context only. */
export function Hazards() {
  const read = useServerFn(loadHazardsView);
  const view = useFeed<HazardsView>(read, 10 * 60_000);
  return (
    <FeedCard title="Hazards: storms, space weather, earthquakes, disaster declarations" blurb="Published US-government lists, read as they are. Useful for questions on tornado counts, solar storms, earthquakes and disaster declarations.">
      {!view ? (
        <Empty view={view} what="the hazard feeds" />
      ) : (
        <>
          <Storms v={view} />
          <Space v={view} />
          <Quakes v={view} />
          <Fema v={view} />
          <FiresAndAir />
        </>
      )}
    </FeedCard>
  );
}
