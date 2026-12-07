// Lines from positioned text runs: pure (no node imports), so pages and the PDF reader (pdf-text.ts) share it.
// y grows downward from the top of the page, like reading order.
export type PdfRun = { x: number; y: number; text: string; size: number; w?: number };
export type PdfPage = { runs: PdfRun[]; lines: string[] };
export type PdfLine = { y: number; size: number; runs: PdfRun[] };

/** Runs grouped into lines top to bottom (baselines within a third of the font size), each left to right. */
export function groupLines(runs: PdfRun[]): PdfLine[] {
  const sorted = runs.filter((r) => r.text !== "").slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: PdfLine[] = [];
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.y - last.y) <= Math.max(1.5, Math.min(last.size, r.size) / 3)) last.runs.push(r);
    else lines.push({ y: r.y, size: r.size, runs: [r] });
  }
  for (const l of lines) l.runs.sort((a, b) => a.x - b.x);
  return lines;
}

/** Runs joined left to right: a gap wider than about a character and a fifth becomes a tab (when `tabs`), a smaller one a space. */
export function joinRuns(rs: PdfRun[], tabs = true): string {
  let s = "";
  let end = -Infinity;
  for (const r of rs) {
    if (s) {
      const gap = r.x - end;
      if (gap > r.size * 1.2) s += tabs ? "\t" : " ";
      else if (gap > r.size * 0.15 && !s.endsWith(" ") && !r.text.startsWith(" ")) s += " ";
    }
    s += r.text;
    end = r.x + (r.w ?? r.text.length * r.size * 0.5);
  }
  return s.replace(/[ ]+/g, " ").trim();
}

/** Runs grouped into lines top to bottom; within a line, left to right, tabs at wide gaps. */
export function toLines(runs: PdfRun[]): string[] {
  return groupLines(runs.filter((r) => r.text.trim() !== ""))
    .map((l) => joinRuns(l.runs))
    .filter((s) => s !== "");
}
