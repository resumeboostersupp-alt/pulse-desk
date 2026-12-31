import { createFileRoute } from "@tanstack/react-router";

// A yes-or-no on whether the site is collecting as it should. Anyone may ask;
// it reveals only ages, counts and a ranking month. A watcher outside the site calls
// it on a schedule and raises an alarm on anything but 200.
// The "bets" block judges Kalshi and Polymarket each on its own (src/lib/bets-health.ts), so one exchange cannot
// stay dead behind the other's fresh list; ?detail=1 adds the whole picture behind the findings. The "quality" block
// (cross-source agreement, split adjustment, stale financials) is amber at worst and never changes "ok". With ?detail=1
// the "database" block repeats the last stored daily check's Database items; it never changes "ok" either.
/** The Database items of the last stored daily check (kv "daily-health"), with when it ran; null when none is stored. */
async function storedDatabase(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>): Promise<{ at: string | null; level: string; items: Array<{ id: string; level: string; text: string }> } | null> {
  try {
    const [row] = await sql<{ items: unknown; at: string | null }>`select value->'items' as items, value->>'at' as at from kv where key = 'daily-health'`;
    const raw = typeof row?.items === "string" ? JSON.parse(row.items) : row?.items;
    if (!Array.isArray(raw)) return null;
    const items = raw.filter((i) => i && i.group === "database").map((i) => ({ id: String(i.id), level: String(i.level), text: String(i.text) }));
    const level = items.some((i) => i.level === "red") ? "red" : items.some((i) => i.level === "amber") ? "amber" : "green";
    return { at: row?.at ?? null, level, items };
  } catch {
    return null;
  }
}

/**
 * The red items of the last stored daily check (kv "daily-health", re-read against today's accepted refusals) and the
 * source watch's alarms (kv "source-watch"), for the health alert (actionsgreen, 2026-12-14): the Daily health and
 * Sources jobs no longer fail on them, so the one alarm path reads them here. The daily check's own "watch" item is
 * left out: it repeats the source watch's alarms, which come one by one with their own ids. Never part of "ok".
 */
async function storedFindings(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>): Promise<{ dailyAt: string | null; daily: Array<{ id: string; level: string; text: string }>; sourcesAt: string | null; sources: Array<{ id: string; text: string }> } | null> {
  try {
    const [{ loadDailyHealth }, { loadSourceWatch }] = await Promise.all([import("@/lib/health-daily.server"), import("@/lib/source-watch.server")]);
    const [kept, watch] = await Promise.all([loadDailyHealth(sql).catch(() => null), loadSourceWatch(sql).catch(() => null)]);
    const h = kept?.health ?? null;
    const daily = (Array.isArray(h?.items) ? (h?.items ?? []) : []).filter((i) => i.level === "red" && i.id !== "watch").map((i) => ({ id: i.id, level: i.level, text: i.text }));
    const sources = (Array.isArray(watch?.alarms) ? watch.alarms : []).map((a) => ({ id: a.id, text: a.text }));
    return { dailyAt: h?.at ?? null, daily, sourcesAt: watch?.at ?? null, sources };
  } catch {
    return null;
  }
}

/**
 * Every kept feed's state against its own cadence: a sentence, the WARMED feeds' counts (the header's figures), the late,
 * failing or empty ones, the on-view feeds' counts, and the always-live block (feed-live.ts: per warmed feed, the share
 * of the last 24 hours it was within its cadence; the worst one is named).
 */
async function feedCheck(sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>): Promise<{ text: string; counts: Record<string, number>; problems: Array<{ key: string; state: string; cls: string; text: string }>; onView: { total: number; failing: number; empty: number; paused: number }; unlisted: number; live: import("@/lib/feed-live").LiveBlock | null; monitors: { text: string; at: string | null; findings: Array<{ id: string; feed: string; kind: string; level: string; text: string }> } } | null> {
  try {
    const { feedsSentence, judgeFeeds } = await import("@/lib/feed-cadence");
    const { judgeLive, LIVE_KEY } = await import("@/lib/feed-live");
    const now = Date.now();
    const v = judgeFeeds(await (await import("@/lib/feed-rows.server")).readFeedRows(sql, now), now);
    const [liveRow] = await sql<{ value: unknown }>`select value from kv where key = ${LIVE_KEY}`.catch(() => [] as Array<{ value: unknown }>);
    const live = judgeLive(liveRow?.value ?? null, now);
    // The per-feed data-quality monitors (feed-monitors.ts): amber findings only, never part of "ok".
    const { loadFeedMonitors } = await import("@/lib/feed-monitors.server");
    const { monitorsSentence } = await import("@/lib/feed-monitors");
    const report = await loadFeedMonitors(sql).catch(() => null);
    const monitors = { text: monitorsSentence(report), at: report?.at ?? null, findings: (report?.findings ?? []).filter((f) => f.level === "amber") };
    return { text: `${feedsSentence(v)} ${live.text}`, counts: v.counts, problems: v.problems.map((p) => ({ key: p.key, state: p.state, cls: p.cls, text: p.text })), onView: v.onView, unlisted: v.unlisted, live, monitors };
  } catch {
    return null;
  }
}

/** How long the pages' chip answer is shared across the site (pipeline3). */
export const CHIP_TTL_MS = 60_000;

/**
 * ?chip=1 (pipeline3): what the header's two chips read (the health pill and the feed chip): the plain answer plus the
 * feeds block, worked out at most once a minute per server (store/cached-read.server.ts, memory only: no write) and served from that
 * copy. Every page load used to ask /api/health AND /api/health?detail=1, each running every check: about 1,055 and
 * 528 calls in 45 minutes on 2026-12-19. The full answer stays at ?detail=1 (Data status and the jobs). An answer
 * that says the database did not answer is never kept.
 */
async function chipAnswer(request: Request): Promise<Response> {
  const inner = new URL(request.url);
  inner.searchParams.delete("chip");
  inner.searchParams.set("feeds", "1");
  const fresh = () => healthGet(new Request(inner, { headers: request.headers }));
  try {
    const [{ getSql }, { cachedRead }] = await Promise.all([import("@/lib/db"), import("@/lib/store/cached-read.server")]);
    const got = await cachedRead(await getSql(), "health-chip", CHIP_TTL_MS, async () => {
      const r = await fresh();
      const body = (await r.json()) as { checks?: Array<{ id?: string }> };
      if (body?.checks?.some((c) => c?.id === "database")) throw new Error("the database did not answer");
      return { status: r.status, body };
    }, Date.now(), { memoryOnly: true });
    return new Response(JSON.stringify(got.value.body), { status: got.value.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-counted-at": got.asOf } });
  } catch {
    return fresh();
  }
}

async function healthGet(request: Request): Promise<Response> {
        // Feeds round 3: one answer shape for the site's /api (api-http.ts): a meta block, an ETag, a plain error body,
        // a checked query and a per-address allowance for callers outside the site.
        const { apiJson, apiError, checkQuery, limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api/health");
        if (limited) return limited;
        const bad = checkQuery(new URL(request.url), { detail: { pattern: /^[01]$/, says: "1 (or 0)" }, feeds: { pattern: /^[01]$/, says: "1 (or 0)" }, chip: { pattern: /^[01]$/, says: "1 (or 0)" } });
        if (bad) return apiError("/api/health", 400, "bad_query", bad);
        if (new URL(request.url).searchParams.get("chip") === "1") return chipAnswer(request);
        try {
          const { getSql } = await import("@/lib/db");
          const { judgeHealth, BETS_LIMIT_MIN } = await import("@/lib/health");
          const { lastFullMonth } = await import("@/lib/buy-window");
          const { betsPicture } = await import("@/lib/bets-health.server");
          const { judgeBets, listFresh, worst, VENUES, VENUE_NAME } = await import("@/lib/bets-health");
          const sql = await getSql();
          const [run] = await sql<{ age: number | null; ok: boolean | null; note: string | null }>`select extract(epoch from (now() - at)) / 60 as age, ok, note from collector_runs where note <> 'started' order by id desc limit 1`;
          const [price] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(at))) / 60 as age from price_points where symbol not like '%@coinbase'`;
          const [scan] = await sql<{ age: number | null }>`select (current_date - max(day)) as age from screen_days`;
          const [plays] = await sql<{ as_of: string | null }>`select value->>'asOf' as as_of from kv where key = 'plays'`;
          const [bets] = await sql<{ age: number | null }>`select extract(epoch from (now() - max(seen_at))) / 60 as age from bets`;
          const now = new Date();
          const health = judgeHealth({
            runAgeMin: run?.age == null ? null : Number(run.age),
            runOk: run?.ok ?? null,
            // Bug sweep 3: a run failed only by standing refusals (api.nasdaq.com) no longer hides a new failure.
            runNote: run?.note ?? null,
            priceAgeMin: price?.age == null ? null : Number(price.age),
            scanAgeDays: scan?.age == null ? null : Number(scan.age),
            playsAsOf: plays?.as_of ?? null,
            lastFullMonth: lastFullMonth(now),
            hoursIntoMonth: (now.getUTCDate() - 1) * 24 + now.getUTCHours(),
            betsAgeMin: bets?.age == null ? null : Number(bets.age),
          });
          // Each exchange's own list age. The combined "bets" check above stays for compatibility; either exchange
          // past the same limit now makes the whole answer not ok.
          // Kept two minutes (bets-picture-cache.server.ts): the picture's full pass over the bets table ran on every call.
          const picture = await (await import("@/lib/bets-picture-cache.server")).cachedBetsPicture(sql, betsPicture);
          const findings = judgeBets(picture);
          const exchanges = Object.fromEntries(
            VENUES.map((venue) => {
              const v = picture.venues[venue];
              // bets12: the oldest open row's age beside the newest, so a list read in parts (Kalshi's, about 2.5 h a lap)
              // shows how far round it has come, not only that its last part was read.
              return [venue, { fresh: listFresh(picture, venue), ageMin: v.newestAgeMin == null ? null : Math.round(v.newestAgeMin), oldestAgeMin: v.oldestAgeMin == null ? null : Math.round(v.oldestAgeMin), seen: { m30: v.seen30, m120: v.seen120, m1440: v.seen1440 }, open: v.open, level: worst(findings.filter((f) => f.venue === venue)) }];
            }),
          );
          for (const venue of VENUES) {
            const age = picture.venues[venue].newestAgeMin;
            const name = VENUE_NAME[venue];
            health.checks.push({
              id: `bets-${venue}`,
              ok: listFresh(picture, venue),
              text: picture.error ? `${name}'s list could not be checked: ${picture.error}` : age == null ? `No open ${name} bets are stored.` : `${name}'s list was last read ${Math.round(age)} minutes ago (limit ${BETS_LIMIT_MIN}).`,
            });
          }
          // Dead-man checks (dataaudit M1, widened by datafound stage A, data-status/dead-man.ts): the age of everything the
          // site writes about itself on a schedule (the daily check, the source watch, the feed monitors, the price
          // cross-checks, the saved copies, the Marketstack run, the macro snapshot, the data-status step), each judged by
          // the one age helper (health.ts ageCheck). AMBER at worst, kept OUT of "ok" and the status code (owner decision
          // A1, default "amber only"): collect.yml fails its run on any answer but 200, every half hour, and the collector
          // cannot mend a job that runs elsewhere. "daily.ok" is false while any is late; "daily.level" says amber.
          const { deadManBlock } = await import("@/lib/data-status/run.server");
          const { deadManLevel } = await import("@/lib/data-status/dead-man");
          const dailyChecks = await deadManBlock(sql).catch(() => [] as Awaited<ReturnType<typeof deadManBlock>>);
          // sentiment4 b: the bet coverage-mood alarm (amber only, like the dead-man checks).
          await import("@/lib/sentiment4/bets.server").then(async (m) => dailyChecks.push(m.coverageCheck(await m.scoringLineage(sql, Date.now())))).catch(() => undefined);
          // card13: our new weather chance, only while its record is switched on (amber only).
          await import("@/lib/card13/live.server").then(async (m) => { const c = await m.wxCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // card7: our own NBA chance, only while its record is switched on (amber only).
          await import("@/lib/card7/live.server").then(async (m) => { const c = await m.nbaCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          await import("@/lib/card5/record.server").then(async (m) => { const c = await m.buysCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // card8: our own NFL chance, only while its record is switched on (amber only).
          await import("@/lib/card8/live.server").then(async (m) => { const c = await m.nflCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // card10: our own MLB chance, only while its record is switched on (amber only).
          await import("@/lib/card10/live.server").then(async (m) => { const c = await m.mlbCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // card2: the bookmakers' lines before the games, only while their reads are switched on (amber only).
          await import("@/lib/card2/read.server").then(async (m) => { const c = await m.readCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // kpm171: listings that leave the stored list before their close, only while their log is switched on (amber only).
          await import("@/lib/kpm171/gone.server").then(async (m) => { const c = await m.goneCheck(sql); if (c) dailyChecks.push(c); }).catch(() => undefined);
          // kpm174: half hours that passed without a read of Kalshi's list (amber at two in a row, never red).
          await import("@/lib/kpm174/late.server").then(async (m) => dailyChecks.push(await m.halfHourCheck(sql))).catch(() => undefined);
          const daily = { ok: dailyChecks.length > 0 && dailyChecks.every((check) => check.ok), level: dailyChecks.length ? deadManLevel(dailyChecks) : "amber", checks: dailyChecks };
          const ok = health.checks.every((check) => check.ok);
          const detail = new URL(request.url).searchParams.get("detail") === "1";
          // Data-quality cross-checks (data-quality.ts): amber findings only, never part of "ok".
          const { loadQualityReport } = await import("@/lib/data-quality.server");
          const { judgeQuality } = await import("@/lib/data-quality");
          const report = await loadQualityReport(sql);
          const qualityFindings = judgeQuality(report, now.getTime());
          const quality = { level: qualityFindings.some((q) => q.level === "amber") ? "amber" : "green", findings: qualityFindings, ...(detail ? { report } : {}) };
          // The daily check's Database section as last stored (one kv read, detail only): no catalog read on a public route.
          const database = detail ? await storedDatabase(sql) : undefined;
          // Each kept feed against its own cadence (feed-cadence.ts, 2026-12-08: late = past twice its refresh time),
          // detail only, never part of "ok": a feed read only when a tab opens can be late because nobody opened it.
          // pipeline3: ?feeds=1 adds this block alone (the header's feed chip, through ?chip=1).
          const feeds = detail || new URL(request.url).searchParams.get("feeds") === "1" ? await feedCheck(sql) : undefined;
          // The request tally per outside host and a quota line per keyed source (net-tally.server.ts, apiaudit
          // 2026-12-08), detail only, never part of "ok": a key past 80% of its limit is a watch.
          const network = detail ? await (await import("@/lib/net-tally.server")).networkBlock(sql).catch(() => null) : undefined;
          // The collector's lanes (backend plan phase 1, jobs/jobs-health.ts): each lane's last run, its week, skipped
          // steps, lease state, the shadow week's grading comparison and host_state's paused hosts. Detail only, amber at
          // worst, never part of "ok".
          const jobs = detail ? await (await import("@/lib/jobs/jobs-health.server")).jobsBlock(sql).catch(() => null) : undefined;
          // The day's listing (day-listing.server.ts, movers round 2026-12-08): how far the session's quotes and listing
          // have got, the Alpaca (IEX) cross-check and what the listing costs in requests. Detail only, never part of "ok".
          const listing = detail ? await (await import("@/lib/day-listing.server")).listingBlock(sql).catch(() => null) : undefined;
          // The point-in-time feature store's coverage (models4, migration 0068): rows, periods, revisions and last
          // known time per series, each feature's span, and any feature row dated before its input was known (none
          // expected). Detail only, never part of "ok"; null until the migration is applied.
          const featureStore = detail
            ? await (async () => {
                const [m, { cachedRead }] = await Promise.all([import("@/lib/store/pit.server"), import("@/lib/store/cached-read.server")]);
                // pipeline2: two passes over the observation and feature stores, counted at most every 15 minutes
                // (the stores change once a collector run), with the time they were counted.
                const got = await cachedRead(sql, "pit-store-coverage", 15 * 60_000, async () => ({ ...(await m.storeCoverage(sql)), lookAhead: await m.lookAheadRows(sql, 5) }));
                return { ...got.value, countedAt: got.asOf };
              })().catch(() => null)
            : undefined;
          // pipeline4: everything stuck (a stored dataset past twice its age rule, a file built in the repo past its
          // cadence with nothing scheduled to rebuild it): red when any, detail only, outside "ok" and the status code
          // (owner decision A1). Worked at most every 15 minutes.
          const stuck = detail
            ? await (async () => {
                const [m, { cachedRead }] = await Promise.all([import("@/lib/freshness/stuck.server"), import("@/lib/store/cached-read.server")]);
                const got = await cachedRead(sql, "health-stuck", 15 * 60_000, () => m.stuckBlock(sql));
                return { ...got.value, countedAt: got.asOf };
              })().catch(() => null)
            : undefined;
          // Sources round 4 (sources4.server.ts): per source "key found: yes/no" and the names looked for (never a
          // value), each reader's state from its kept copy, the BALLDONTLIE tier check and Marketstack's arithmetic.
          // Detail only, never part of "ok"; no outside request.
          const sources4 = detail ? await (await import("@/lib/sources4.server")).sources4Health({ sql }).catch(() => null) : undefined;
          // Sources round 5 (sources5.server.ts): the same names-only key block, each reader's state from its kept copy,
          // and OpenFIGI's count of the left-out symbols it explained. Detail only, never part of "ok"; no outside request.
          const sources5 = detail ? await (await import("@/lib/sources5.server")).sources5Health({ sql }).catch(() => null) : undefined;
          // The long store of daily closes the swing ranking reads (closes-daily.ts): one kept row, never part of "ok".
          const closesStats = await (await import("@/lib/closes-daily.server")).readStats(sql);
          const dailyCloses = { text: (await import("@/lib/closes-daily")).closesLine(closesStats), ...(closesStats ?? {}) };
          // The live check (watch, live-check.ts): the last run of the GitHub job that loads every page and sub-tab after
          // each deploy and once a day, as kept in kv "live-check". Never part of "ok": a broken page is not something the
          // collector can mend, and collect.yml would run it on every 503. The health alert (health-alert.yml) reads it.
          const liveCheck = await (async () => {
            const lc = await import("@/lib/live-check");
            const [row] = await sql<{ value: unknown }>`select value from kv where key = ${lc.LIVE_CHECK_KEY}`;
            const summary = lc.cleanLiveCheck(typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null), now.getTime());
            const line = lc.liveCheckLine(summary, now.getTime());
            return { level: line.level, text: line.text, at: summary?.at ?? null, ageHours: line.ageHours == null ? null : Math.round(line.ageHours * 10) / 10, build: summary?.build ?? null, loads: summary?.loads ?? 0, hard: summary?.hard ?? 0, soft: summary?.soft ?? 0, runUrl: summary?.runUrl ?? null, ...(detail ? { failures: summary?.failures ?? [] } : {}) };
          })().catch(() => null);
          // The revenue-growth history test's progress on the deployed server (revgrowth-history.server.ts): files stored,
          // groups worked out, scored or not. Detail only, never part of "ok"; null until the step has been switched on.
          const revgrowthHistory = detail ? await (await import("@/lib/revgrowth-history.server")).revgrowthProgress(sql).catch(() => null) : undefined;
          // Tiingo, research only (tiingo-research.server.ts): "key found: yes/no; looked for NAMES" (never a value), the
          // licence line, the quota and the store's counts. Detail only, never part of "ok"; no outside request.
          const tiingo = detail ? await (await import("@/lib/tiingo-research.server")).tiingoHealth(sql).catch(() => null) : undefined;
          // Bet media and outside sources (bet-media/media.server.ts, bet-outside/outside.server.ts): coverage by subject and
          // by kind of question, the labelled check behind what is shown, each source's last good read and any gone
          // quiet, the crowd lists and any held host. Detail only, never part of "ok"; no outside request.
          const betMedia = detail
            ? await (async () => {
                const [m, o] = await Promise.all([(await import("@/lib/bet-media/media.server")).mediaHealth(sql), (await import("@/lib/bet-outside/outside.server")).outsideHealth(sql)]);
                return { media: m, outside: o };
              })().catch(() => null)
            : undefined;
          // Marketstack on the paid plan (marketstack.server.ts): key found yes/no, requests used / allowed this month, the
          // lanes, listings covered, the accuracy comparison and what may be shown. Detail only; no outside request.
          const marketstack = detail ? await (await import("@/lib/marketstack.server")).marketstackHealth(sql).catch(() => null) : undefined;
          // Per-tab freshness (fresh1, tab-freshness.ts): each tab's stored sources against their own cadence, amber past
          // one and red past three. The level and one sentence always; each tab's blocks with detail. Never part of "ok".
          const tabFreshness = await (async () => {
            const tf = await import("@/lib/tab-freshness");
            const nowMs = now.getTime();
            // fresh1: the ages come from the one reader the nightly check uses too (tab-freshness.server.ts).
            const book = await (await import("@/lib/tab-freshness.server")).readAgeBook(sql, nowMs, {
              pricesAgeMin: price?.age == null ? null : Number(price.age),
              betsAgeMin: Object.fromEntries(VENUES.map((venue) => [venue, picture.venues[venue].newestAgeMin ?? null])),
            });
            const judged = tf.judgeTabs(book);
            // enterprise1: the "data is fresh" service level's sample, at most one an hour (src/lib/slo.server.ts).
            const [{ freshSample }, { writeFreshSampleIfDue }] = await Promise.all([import("@/lib/slo"), import("@/lib/slo.server")]);
            await writeFreshSampleIfDue(sql, freshSample(judged.tabs, nowMs), nowMs);
            // fresh1: the staleness alarm, every figure more than two of its own cadences late (tab-freshness.ts staleAlarms).
            const alarms = tf.staleAlarms(judged.tabs);
            return { level: judged.level, text: judged.text, lateSources: tf.lateSources(judged.tabs), alarms, alarmText: tf.staleAlarmText(alarms), ...(detail ? { tabs: judged.tabs } : { late: judged.tabs.filter((t) => t.level === "amber" || t.level === "red").map((t) => ({ tab: t.tab, level: t.level, text: t.text })) }) };
          })().catch(() => null);
          // The clock (rt2, rt-clock-health.ts): its two chains' heartbeats, one per database window. Never part of "ok";
          // the health alert raises it (job:clock) when red, so a stopped clock reaches the owner as one GitHub issue.
          const clock = await (async () => {
            const C = await import("@/lib/rt-clock-health");
            const row = await C.readClock(sql);
            // cicd2: the dead-man's switch (actions-silence.ts): red when nothing from GitHub has arrived for 3 hours, or
            // the Health alert (the issue opener) has not started for 6, so the header's pill shows what no job can say.
            const actions = await (async () => {
              const [{ actionsSilence }, { ACTIONS_RUNS_KEY }] = await Promise.all([import("@/lib/actions-silence"), import("@/lib/actions-runs")]);
              const [ar] = await sql<{ value: unknown }>`select value from kv where key = ${ACTIONS_RUNS_KEY}`;
              const raw = (typeof ar?.value === "string" ? JSON.parse(ar.value) : (ar?.value ?? null)) as { storedAt?: unknown; latest?: unknown } | null;
              const log = raw && typeof raw.storedAt === "number" ? { storedAt: raw.storedAt, latest: (Array.isArray(raw.latest) ? raw.latest : []).map((r: { workflow?: unknown; at?: unknown }) => ({ workflow: String(r?.workflow ?? ""), at: Number(r?.at) })) } : null;
              return actionsSilence(log, [row?.a?.at, row?.b?.at], now.getTime());
            })().catch(() => null);
            return { ...C.clockHealth(row, now.getTime()), ...(actions ? { actions } : {}) };
          })().catch(() => null);
          const stored = await storedFindings(sql);
          // enterprise1: the three service levels over 30 days and their error budgets (src/lib/slo.ts). Never part of
          // "ok"; a fast burn is red, which the health alert turns into a GitHub issue (site-health.ts "slo").
          const slo = await (await import("@/lib/slo.server")).sloBlock(sql, now.getTime());
          // The weekly digest (proof-digest.ts, nextlevel bet 4): its newest week and age only, never its content (this
          // answer is public). Amber after 8 days, red after 15, so a stopped digest job reaches the owner through the
          // health alert's email with no content. Never part of "ok".
          const proofDigest = await (await import("@/lib/proof-digest.server")).digestHealthBlock(sql, now.getTime()).catch(() => null);
          // jobs1: failed GitHub runs in the last 24 hours (the Watch job's stored list) and the hand-kept tables' dates.
          const actions = await (async () => {
            const [{ ACTIONS_RUNS_KEY, failureItems }, { lateItems }, { WORKFLOW_SCHEDULES }] = await Promise.all([import("@/lib/actions-runs"), import("@/lib/missed-runs"), import("@/lib/workflow-schedules")]);
            const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ACTIONS_RUNS_KEY}`;
            const raw = typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null);
            const log = raw && typeof raw.storedAt === "number" ? raw : null;
            // cicd1: the missed-run alarm (missed-runs.ts): each timed data job more than two cadences late, amber.
            return { failed: failureItems(log, now.getTime()), late: lateItems(log, WORKFLOW_SCHEDULES, now.getTime()) };
          })().catch(() => null);
          const handTables = await import("@/lib/hand-tables").then((m) => m.handTableItems(now.toISOString().slice(0, 10))).catch(() => null);
          // datacheck1: the standing data check's last run (datacheck1/standing.ts): red when a sampled table's
          // disagreements with its stored rows rose since the last reading, or the check has not run for six hours. Never
          // part of "ok"; the items name the table and its figures (no row data beyond three examples with ?detail=1).
          const dataCheck = await (async () => {
            const [{ readStanding }, { judgeStanding }] = await Promise.all([import("@/lib/datacheck1/standing.server"), import("@/lib/datacheck1/standing")]);
            const v = judgeStanding(await readStanding(sql), now.getTime());
            return detail ? v : { level: v.level, text: v.text, at: v.at, ageMin: v.ageMin, items: v.items.filter((i) => i.level !== "green").slice(0, 12) };
          })().catch(() => null);
          // Every stock (universe-wide.server.ts, marketstack3 b): listings by venue, how many carry a price and how fresh.
          const universe = detail ? await (await import("@/lib/universe-wide.server")).universeHealth(sql).catch(() => null) : undefined;
          // Browser error reports (clientwatch, src/lib/client-errors.ts): the last hour and day; amber when 5 or more
          // browsers sent the same error inside an hour. Never part of "ok". The plain answer (public with the lock off,
          // and read by the GitHub jobs) carries counts and the level only; ?detail=1 adds the groups by message and build.
          const ce = await (await import("@/lib/client-errors.server")).clientErrorsBlock(sql, now.getTime()).catch(() => null);
          const clientErrors = ce ? { level: ce.level, hour: ce.hour, day: ce.day, widespread: ce.widespread.length, text: ce.widespread.length ? `${ce.widespread[0].browsers} browsers sent the same error in the last hour (?detail=1 for which).` : ce.text, unavailable: ce.unavailable, ...(detail ? { groups: ce.groups, widespreadErrors: ce.widespread } : {}) } : null;
          // earn2: how late new company filings reach the site and any the SEC named that are missing (filings/new.server.ts).
          // Never part of "ok"; amber or red reaches the owner through the health alert (site-health.ts "filings:late").
          const newFilings = await import("@/lib/filings/new.server").then((m) => m.newFilingsHealth(sql, now.getTime())).catch(() => null);
          const body = { ok, daily, ...(newFilings ? { newFilings } : {}), ...(slo ? { slo } : {}), ...(clientErrors ? { clientErrors } : {}), dailyCloses, ...(tabFreshness ? { tabFreshness } : {}), ...(liveCheck ? { liveCheck } : {}), ...(proofDigest ? { proofDigest } : {}), ...(actions ? { actions } : {}), ...(handTables ? { handTables } : {}), ...(dataCheck ? { dataCheck } : {}), ...(clock ? { clock } : {}), ...(stored ? { findings: stored } : {}), ...(marketstack !== undefined ? { marketstack } : {}), ...(universe !== undefined ? { universe } : {}), ...(tiingo !== undefined ? { tiingo } : {}), ...(revgrowthHistory !== undefined ? { revgrowthHistory } : {}), ...(betMedia ? { betMedia } : {}), checks: health.checks, bets: { level: worst(findings), exchanges, findings, ...(detail ? { picture } : {}) }, quality, ...(database ? { database } : {}), ...(feeds ? { feeds } : {}), ...(network ? { network } : {}), ...(jobs ? { jobs } : {}), ...(listing ? { listing } : {}), ...(sources4 ? { sources4 } : {}), ...(sources5 ? { sources5 } : {}), ...(featureStore !== undefined ? { featureStore } : {}), ...(stuck ? { stuck } : {}) };
          // As of: the newest of the collector's last run and the newest stored price the checks read.
          const asOf = [run?.age, price?.age].filter((a): a is number => a != null).map((a) => new Date(now.getTime() - Number(a) * 60_000).toISOString()).sort().pop() ?? null;
          return apiJson(request, "/api/health", body, { status: ok ? 200 : 503, cache: "no-store", asOf, source: "the site's own database (collector runs, prices, scans, bets, kept feeds)" });
        } catch {
          return apiJson(request, "/api/health", { ok: false, checks: [{ id: "database", ok: false, text: "The database did not answer." }] }, { status: 503, cache: "no-store", asOf: null, source: "the site's own database" });
        }
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // pipeline3: who asks, counted by kind only (health-callers.ts; one write per instance every ten minutes).
        void import("@/lib/health-callers.server").then((m) => m.countHealthCall(request, async () => (await import("@/lib/db")).getSql()));
        return healthGet(request);
      },
    },
  },
});
