// sent3: one view counted once (register 2026-12-31-sent3-who-says-what-and-why, "once"). Pure.
//   copies of one story          the same words within 72 hours, any outlet: the earliest stands
//   one speaker                  counts once for an asset in the seven days, by the newest view; both ways on one day: mixed
//   an outlet for itself         is one speaker, however many pieces it runs
//   a speaker without a name     is joined to an earlier view of the same kind and direction within three days when at least
//                                half of the words are the same
//   told again                   the same speaker, the same direction in the 30 days before, no new rating or target: left out
import { isOutsideView, type ViewRead } from "./types.ts";

const DAY = 86_400_000;
export const ONCE = { days: 7, before: 30, copyHours: 72, joinDays: 3, sameWords: 0.5 } as const;
export type Said = { title: string; url: string; at: string; outlet: string; read: ViewRead };
export type Voice = Said & { /** Who, in words: the name, else the outlet, else null. */ who: string | null; /** Other headlines that carried or repeated it. */ copies: number };
export type Counted = { voices: Voice[]; /** Headlines with an outside view in the seven days. */ headlines: number; toldAgain: number };

const plain = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (s: string): Set<string> => new Set(plain(s).split(" ").filter((w) => w.length > 2));
/** Shared words as a part of all the words of the two headlines. */
export function sameWords(a: string, b: string): number {
  const x = words(a), y = words(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  const all = x.size + y.size - both;
  return all ? both / all : 0;
}
const speakerKey = (s: Said): string | null => (s.read.name ? `name ${plain(s.read.name)}` : s.read.speaker === "journalist" && s.outlet ? `outlet ${plain(s.outlet)}` : null);

/** The independent views of the seven days before `now`, newest first. Nothing after `now` is seen. */
export function countOnce(said: readonly Said[], now: number): Counted {
  const all = said.filter((s) => isOutsideView(s.read) && Date.parse(s.at) <= now && now - Date.parse(s.at) <= (ONCE.days + ONCE.before) * DAY).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.url.localeCompare(b.url));
  const from = now - ONCE.days * DAY;
  const headlines = all.filter((s) => Date.parse(s.at) > from).length;
  // Copies: the earliest stands, wherever it ran.
  const stories: Array<Said & { copies: number }> = [], seen = new Map<string, Said & { copies: number }>();
  for (const s of all) {
    const k = plain(s.title), first = seen.get(k);
    if (first && Date.parse(s.at) - Date.parse(first.at) <= ONCE.copyHours * 3_600_000) { first.copies++; continue; }
    const own = { ...s, copies: 0 };
    seen.set(k, own);
    stories.push(own);
  }
  const by = new Map<string, Array<Said & { copies: number }>>(), nameless: Array<Array<Said & { copies: number }>> = [];
  for (const s of stories) {
    const key = speakerKey(s);
    if (key) { by.set(key, [...(by.get(key) ?? []), s]); continue; }
    const t = Date.parse(s.at);
    const near = nameless.find((g) => g.some((o) => o.read.speaker === s.read.speaker && o.read.direction === s.read.direction && t - Date.parse(o.at) <= ONCE.joinDays * DAY && sameWords(o.title, s.title) >= ONCE.sameWords));
    if (near) near.push(s); else nameless.push([s]);
  }
  const voices: Voice[] = [];
  let toldAgain = 0;
  for (const [named, group] of [...[...by.values()].map((g) => [true, g] as const), ...nameless.map((g) => [false, g] as const)]) {
    const fresh = group.filter((s) => Date.parse(s.at) > from);
    if (!fresh.length) continue;
    const newest = fresh[fresh.length - 1];
    if (group.length > fresh.length && !fresh.some((s) => s.read.action)) {
      const old = group.filter((s) => Date.parse(s.at) <= from);
      // An unnamed group already began before the seven days; a speaker said the same before.
      if (!named || old.some((s) => s.read.direction === newest.read.direction)) { toldAgain++; continue; }
    }
    const day = newest.at.slice(0, 10), sameDay = new Set(fresh.filter((s) => s.at.slice(0, 10) === day).map((s) => s.read.direction));
    const read = sameDay.has("up") && sameDay.has("down") ? { ...newest.read, direction: "mixed" as const } : newest.read;
    voices.push({ ...newest, read, who: newest.read.name ?? (newest.read.speaker === "journalist" ? newest.outlet : null), copies: group.reduce((n, s) => n + s.copies + 1, 0) - 1 });
  }
  voices.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.url.localeCompare(b.url));
  return { voices, headlines, toldAgain };
}
