// charts2 item 4: the chart engine draws on a canvas, which cannot read CSS variables, so its colours are read from the
// site's own tokens (styles.css) once per theme: dark by default, light when the device asks for it. A change of the
// device's theme reads them again and the chart repaints. No colour is written here: every one comes from a token.
import { useSyncExternalStore } from "react";

/**
 * The tokens the price chart draws with, each written out as the CSS it reads: Tailwind emits a theme variable only
 * where the source names it, so a token read only by name here would be missing from the page (each one's contrast on
 * the card is checked in charts2.test.ts, both themes).
 */
export const CHART_VARS = {
  "bg": "var(--color-bg)",
  "surface": "var(--color-surface)",
  "surface-2": "var(--color-surface-2)",
  "fg": "var(--color-fg)",
  "muted": "var(--color-muted)",
  "border": "var(--color-border)",
  "primary": "var(--color-primary)",
  "info": "var(--color-info)",
  "warn": "var(--color-warn)",
  "up": "var(--color-up)",
  "down": "var(--color-down)",
  "chart-price": "var(--color-chart-price)",
  "chart-grid": "var(--color-chart-grid)",
  "series-amber": "var(--color-series-amber)",
  "series-slate": "var(--color-series-slate)",
  "series-gold": "var(--color-series-gold)",
  "series-purple": "var(--color-series-purple)",
  "series-olive": "var(--color-series-olive)",
  "series-copper": "var(--color-series-copper)",
  "series-coral": "var(--color-series-coral)",
  "series-lavender": "var(--color-series-lavender)",
  "series-blue": "var(--color-series-blue)",
  "series-teal": "var(--color-series-teal)",
  "series-periwinkle": "var(--color-series-periwinkle)",
  "series-khaki": "var(--color-series-khaki)",
  "series-orange": "var(--color-series-orange)",
} as const;
export const CHART_TOKENS = Object.keys(CHART_VARS) as ReadonlyArray<keyof typeof CHART_VARS>;
export type ChartToken = keyof typeof CHART_VARS;
export type Palette = Readonly<Record<ChartToken, string>> & { readonly font: string; readonly scheme: "dark" | "light" };

/** `var(--color-series-amber)` as its token name, for the chips' colours written as CSS. */
export function tokenOf(cssVar: string): ChartToken | null {
  const m = /^var\(--color-([a-z0-9-]+)\)$/.exec(cssVar.trim());
  return m && (CHART_TOKENS as readonly string[]).includes(m[1]) ? (m[1] as ChartToken) : null;
}

const LIGHT = "(prefers-color-scheme: light)";
let cached: Palette | null = null;

function read(): Palette | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const css = window.getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  // A token the stylesheet does not have would stop the canvas: it falls back to the text colour.
  const fg = css.getPropertyValue("--color-fg").trim() || window.getComputedStyle(document.body).color;
  for (const k of CHART_TOKENS) out[k] = css.getPropertyValue(CHART_VARS[k].slice(4, -1)).trim() || fg;
  const font = css.getPropertyValue("--font-mono").trim() || window.getComputedStyle(document.body).fontFamily;
  const scheme = window.matchMedia?.(LIGHT).matches ? "light" : "dark";
  return { ...(out as Record<ChartToken, string>), font, scheme };
}

function snapshot(): Palette | null {
  if (!cached) cached = read();
  return cached;
}

function subscribe(fn: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(LIGHT);
  const on = () => {
    cached = read();
    fn();
  };
  mq.addEventListener?.("change", on);
  return () => mq.removeEventListener?.("change", on);
}

/** The chart's colours for the current theme; null while rendering on the server (the chart draws only in a browser). */
export function usePalette(): Palette | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
