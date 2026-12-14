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
