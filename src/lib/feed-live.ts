// "Feeds always live" (feeds round 3, owner 2026-12-08). Pure.
//
// Each collector warm step (feed-warm.server.ts, feeds lane) ends with one SAMPLE: the warmed feeds that are late at
// that moment (feed-cadence.ts: past twice their warmed cadence, or never read). The last 24 hours of samples are kept
// in kv "feed-live" (one sample per half-hour beat, at most LIVE_SAMPLES). Per warmed feed, "live" is the share of the
// day's samples in which it was not late; the target is LIVE_TARGET (99%). A missed beat (no collector run) is a
// missing sample, not a live one: the block says how many of the day's 48 beats were sampled, and a day with fewer
// than half sampled is amber whatever the shares say, because the monitor itself did not run.
//
// Why samples and not read times: the copy keeps only its last read time, so "was it within cadence at 03:00?" cannot be
// answered afterwards. A half-hourly yes/no is the cheapest record that can, and 48 short lists a day is a few KB.

import { FEED_RULES, LIVE_SAMPLES, LIVE_TARGET } from "./feed-classes.ts";
import type { FeedVerdict } from "./feed-cadence.ts";

export const LIVE_KEY = "feed-live";
const DAY = 86_400_000;
/** Two samples closer than this are one beat (the feeds lane can run twice in a window after a retry). */
const SAME_BEAT_MS = 20 * 60_000;

export type LiveSample = { at: number; late: string[] };
export type LiveStore = { v: 1; samples: LiveSample[] };
/**
 * fresh1 (2026-12-21): `lateAt` is when each late sample was taken (ISO, oldest first), so a feed under the target can
 * be matched to the collector run that left it late; the store already held the times, the block now shows them.
 */
export type LiveFeed = { key: string; share: number; lateSamples: number; lateAt?: string[] };
export type LiveBlock = {
  target: number;
  /** Samples in the last 24 hours, and how many half-hour beats that day had. */
  samples: number;
  beats: number;
  level: "green" | "amber";
  /** Warmed feeds under the target, worst first. */
  below: LiveFeed[];
  /** The worst warmed feed (lowest share), or null when every one was live in every sample. */
  worst: LiveFeed | null;
  text: string;
};

const asStore = (v: unknown): LiveStore => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  const samples = o && typeof o === "object" && Array.isArray((o as LiveStore).samples) ? (o as LiveStore).samples : [];
  return { v: 1, samples: samples.filter((s) => s && typeof s.at === "number" && Array.isArray(s.late)).map((s) => ({ at: s.at, late: s.late.filter((k) => typeof k === "string") })) };
};

/** The late warmed feeds of one verdict: the sample's content. */
export const lateWarmed = (v: Pick<FeedVerdict, "feeds">): string[] => v.feeds.filter((f) => f.cls === "warmed" && f.state === "late").map((f) => f.key).sort();

/** The store with one more sample: the same beat replaces the earlier sample; older than a day is dropped. */
export function addSample(stored: unknown, sample: LiveSample): LiveStore {
  const s = asStore(stored);
  const kept = s.samples.filter((x) => sample.at - x.at < DAY && Math.abs(sample.at - x.at) >= SAME_BEAT_MS);
  return { v: 1, samples: [...kept, sample].sort((a, b) => a.at - b.at).slice(-LIVE_SAMPLES) };
}

const pct = (x: number) => `${(Math.floor(x * 1000) / 10).toFixed(1)}%`;

/** The always-live block for health and the Sources page. */
export function judgeLive(stored: unknown, now: number, warmedKeys: readonly string[] = FEED_RULES.filter((r) => r.cls === "warmed" && !r.prefix).map((r) => r.key)): LiveBlock {
  const day = asStore(stored).samples.filter((x) => now - x.at < DAY && x.at <= now);
  const n = day.length;
  const lateCount = new Map<string, number>();
  const lateTimes = new Map<string, number[]>();
  for (const s of day) {
    for (const k of s.late) {
      lateCount.set(k, (lateCount.get(k) ?? 0) + 1);
      lateTimes.set(k, [...(lateTimes.get(k) ?? []), s.at]);
    }
  }
  const feeds: LiveFeed[] = warmedKeys.map((key) => ({ key, lateSamples: lateCount.get(key) ?? 0, share: n ? 1 - (lateCount.get(key) ?? 0) / n : 1 }));
  for (const f of feeds) if (f.lateSamples) f.lateAt = (lateTimes.get(f.key) ?? []).sort((a, b) => a - b).map((t) => new Date(t).toISOString());
  feeds.sort((a, b) => a.share - b.share || a.key.localeCompare(b.key));
  const below = feeds.filter((f) => f.share < LIVE_TARGET);
  const worst = feeds[0] && feeds[0].lateSamples > 0 ? feeds[0] : null;
  const thin = n < LIVE_SAMPLES / 2;
  const level = below.length || thin ? "amber" : "green";
  const head = n === 0 ? "No always-live samples in the last 24 hours yet (the collector's warm step takes one each half hour)." : `${warmedKeys.length - below.length} of ${warmedKeys.length} warmed feeds were within their cadence in at least ${pct(LIVE_TARGET)} of the last 24 hours (${n} of ${LIVE_SAMPLES} half-hour checks${thin ? ", too few to judge the day fully" : ""}).`;
  const tail = worst ? ` Worst: ${worst.key}, live ${pct(worst.share)} of the day.` : "";
  return { target: LIVE_TARGET, samples: n, beats: LIVE_SAMPLES, level, below, worst, text: head + tail };
}
