// weak1 (W1 b): the key pages the integrator looks at after every deploy, photographed by the live check at 1440 and
// 375 px (scripts/key-shots.mjs; artifact live-check, folder key-shots/), plus two quiet-view loads (?quiet=1) that
// must open no connection to any host but the site (src/lib/quiet-view.ts). Pure, so it is tested without a browser.

export const KEY_VIEWPORTS = [
  { name: "wide", width: 1440, height: 900 },
  { name: "phone", width: 375, height: 812 },
];

/**
 * id: the file name; path: the address; click: a button's exact text to press after the page has drawn (the chart's
 * span buttons); scrollTo: a selector brought into view before the photo; open: a selector clicked to open a panel.
 */
export const KEY_SHOTS = [
  { id: "ccl-1d", path: "/?tab=markets&s=CCL&k=equity", click: "1D" },
  { id: "ccl-5d", path: "/?tab=markets&s=CCL&k=equity", click: "5D" },
  { id: "today", path: "/" },
  // tabs35: the rows that open a bet's panel are on the Events view (bet-value.tsx RowList); Kalshi opens on
  // Opportunities, which has none, so the first live check of this list (run 51283696475) timed out on both widths.
  { id: "kalshi-bet-panel", path: "/?tab=kalshi&v=events", open: 'main button[aria-haspopup="dialog"]' },
  { id: "site-status", path: "/?tab=sources&v=status" },
  { id: "track-record-scorecard", path: "/?tab=record&v=calls", scrollTo: "#how-good-are-our-predictions" },
  { id: "screener", path: "/?tab=screener" },
  // tabs38: the Weather card's two picks (crowd and ours, weak3's owner decision 2026-12-24), on the first station's
  // nearest open day. Bet tabs are never opened from a builder's machine, so this photo is how the card is seen.
  // tabs39: the first pair that is drawn (":visible"): the first station's only day was folded as decided in run
  // 51549368103, so the phone photo showed that station's folded line and no pick at all.
  { id: "weather-pick", path: "/?tab=weather&v=ladders", scrollTo: '[data-pick-pair="Weather"]:visible' },
  // The quiet view: judged on what it opened, photographed like the rest.
  { id: "quiet-today", path: "/?quiet=1", quiet: true },
  { id: "quiet-ccl-1d", path: "/?tab=markets&s=CCL&k=equity&quiet=1", click: "1D", quiet: true },
];

export const shotName = (shot, vp) => `${shot.id}@${vp}.png`;

/** A Content-Security-Policy refusal in the console: something on the page asked for another host and was stopped. */
export const CSP_REFUSAL = /Content Security Policy|Refused to (connect|load|frame)/i;

/**
 * The verdict on one quiet load: clean when nothing reached another host (no outside request, no socket) and the note
 * was drawn. Refusals the policy made inside the browser are listed (they never left it) so the code asking can go.
 */
export function quietVerdict(rec) {
  const outside = Object.keys(rec.outsideHosts ?? {});
  const sockets = rec.socketsHeld ?? [];
  const problems = [];
  if (outside.length) problems.push(`asked outside hosts: ${outside.join(", ")}`);
  if (sockets.length) problems.push(`opened outside sockets: ${sockets.join(", ")}`);
  if (rec.note === false) problems.push("the quiet-view note was not drawn");
  if (rec.cspHeader === false) problems.push("the answer carried no site-only policy");
  return { clean: problems.length === 0, problems, refusedInBrowser: (rec.cspRefusals ?? []).length };
}

/**
 * tabs36 (weak2's W1 item): one step of a shot (the button press, the panel click, the scroll), run so that a step
 * that misses is written down and the photo is still taken. Before, a missed click threw past the photo, so the record
 * of run 51283696475 showed nothing of what the Kalshi page drew. Returns true when the step ran.
 */
export async function runStep(rec, step, fn) {
  try {
    await fn();
    return true;
  } catch (e) {
    (rec.missed ??= []).push({ step, error: String(e?.message ?? e).split("\n")[0].slice(0, 160) });
    return false;
  }
}

/** The note column: the quiet verdict, the steps that missed (the photo then shows the page without them), or the error. */
export function shotNote(r) {
  const q = r.quiet ? quietVerdict(r) : null;
  const parts = [];
  if (q) parts.push(q.clean ? "quiet: clean" : `quiet: ${q.problems.join("; ")}`);
  for (const m of r.missed ?? []) parts.push(`missed ${m.step}: ${m.error}`);
  if (r.error) parts.push(r.error);
  return parts.join("; ");
}

/** One line per shot for the job summary. */
export function keyShotsMarkdown(records) {
  const lines = ["## Key-page screenshots (weak1)", "", "| page | width | file | outside asked | sockets | note |", "|---|---|---|---|---|---|"];
  for (const r of records) {
    lines.push(`| ${r.id} | ${r.viewport} | ${r.file ?? "(no photo)"} | ${Object.keys(r.outsideHosts ?? {}).join(", ") || "none"} | ${(r.socketsHeld ?? []).join(", ") || "none"} | ${shotNote(r)} |`);
  }
  return `${lines.join("\n")}\n`;
}
