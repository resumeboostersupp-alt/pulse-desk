// sent3: from stored headlines to the outside views in them, for one asset. Pure. The page and the Sentiment tab's list
// both come through here, so they cannot disagree about what a view is.
import { outletOf } from "../sentiment-core/outlets.ts";
import { relevanceOf, type EntityProfile } from "../sentiment-core/relevance.ts";
import type { Said } from "./once.ts";
import { readView } from "./read.ts";

export type Headline = { title: string; url: string; at: string; outlet: string; source: string };
/** The headline read for this asset, or null when it is not about it or its time cannot be read. */
export function saidOf(h: Headline, e: EntityProfile, symbol: string): Said | null {
  const at = Date.parse(h.at), title = h.title.replace(/\s+/g, " ").trim().slice(0, 240);
  if (!title || !Number.isFinite(at) || relevanceOf(title, null, e).level !== "about") return null;
  const o = outletOf(h.outlet, h.source, h.url, title), outlet = o.name ?? (h.outlet || "an outlet without a name");
  return { title, url: h.url, at: new Date(at).toISOString(), outlet, read: readView({ title, symbol, name: e.short, cls: e.cls, outlet, voice: o.voice }) };
}
