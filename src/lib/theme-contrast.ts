// ux1 (brief: "dark and light themes checked for contrast"): WCAG 2 contrast from the theme tokens in styles.css, so the
// check runs on every test run instead of by eye. Pure: reads the CSS text it is given.

export type Theme = Record<string, string>;

/** The `--color-*` tokens of the dark theme (@theme) and the light one (the prefers-color-scheme: light block). */
export function themesOf(css: string): { dark: Theme; light: Theme } {
  const block = (start: number) => {
    const open = css.indexOf("{", start);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
    }
    return "";
  };
  const tokens = (text: string): Theme => Object.fromEntries([...text.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]));
  const dark = tokens(block(css.indexOf("@theme")));
  const light = { ...dark, ...tokens(block(css.indexOf("@media (prefers-color-scheme: light)"))) };
  return { dark, light };
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = (hex: string): number => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The WCAG 2 contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** `top` laid over `under` at `alpha` (a tinted fill such as bg-up/10), as one colour. */
export function over(top: string, under: string, alpha: number): string {
  const a = rgb(top);
  const b = rgb(under);
  return `#${a.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

// ux2 (owner 2026-12-19: a new colour design; brief: BUY green and SELL red "that stay distinct for colour-blind
// readers"). Colour-vision simulation (Machado, Oliveira and Fernandes 2009, severity 1.0, in linear sRGB) and the
// OKLab distance between two colours, so a test can say how far apart up and down stay for a reader without red or
// green cones. OKLab distances: about 0.02 is a just-visible step; the pre-ux2 pair measured 0.047 under deuteranopia.
export type Vision = "normal" | "deuteranopia" | "protanopia";
const MACHADO: Record<Exclude<Vision, "normal">, number[][]> = {
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
};
const lin2 = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearOf = (hex: string, vision: Vision): number[] => {
  const l = rgb(hex).map((v) => lin2(v / 255));
  if (vision === "normal") return l;
  return MACHADO[vision].map((r) => Math.min(1, Math.max(0, r[0] * l[0] + r[1] * l[1] + r[2] * l[2])));
};
const oklab = ([r, g, b]: number[]): [number, number, number] => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
/** How far apart two colours look (OKLab distance) to a reader with the given colour vision. */
export function seenApart(a: string, b: string, vision: Vision = "normal"): number {
  const [x, y] = [oklab(linearOf(a, vision)), oklab(linearOf(b, vision))];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
