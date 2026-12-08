# Design system (src/components/ui)

UI/UX round 3, 2026-12-07. One look for every tab: calm, dense, legible. Tokens live in `src/styles.css`; the
components here use them. Build new UI from these pieces instead of hand-made classes.

## Tokens (src/styles.css)

| Kind | Tokens | Notes |
| --- | --- | --- |
| Surfaces | `bg`, `surface`, `surface-2`, `surface-3` | Neutral graphite (dark) / cool grey (light). Cards are `surface` on `bg`. |
| Borders | `border`, `border-strong` | Hairlines; `border-strong` under table headers and around pop-ups. |
| Text | `fg`, `muted` | Both clear WCAG AA on every surface, both themes. |
| Accent | `primary`, `primary-ink` | The one brand colour. Use for the open page, the single headline card, focus. Not for every link. |
| Semantic | `up`, `down`, `warn`, `info` | Up/down always travel with ▲▼ (see `Delta`), never colour alone. |
| Type | `text-display` 30, `text-h1` 24, `text-h2` 18, `text-h3` 15, body `text-sm` 14, `text-xs` 13, `text-label` 12 | `.t-h3`, `.t-label` classes; `.num` = mono, tabular, no wrap. |
| Spacing | Tailwind 4-pt grid: 1/2/3/4/6/8 = 4/8/12/16/24/32 px | |
| Radius | `rounded-md` 6 (controls), `rounded-xl` / `--radius-card` 10 (cards), `rounded-full` (status pills only) | |
| Elevation | `--shadow-card`, `--shadow-pop` | Cards get a hairline shadow; pop-ups and tooltips the larger one. |
| Density | `--row-y`, `--cell-x` | Compact table rows with a mouse, roomier on touch (`pointer: coarse`). |

## Components

| Component | File | Use |
| --- | --- | --- |
| `PageHeader`, `Freshness`, `SectionHeading` | page-header.tsx | Every tab's title, one line on what it shows, as-of time with a freshness dot, actions, AnswerLine. |
| `Section` | section.tsx | A card with the one header: title, line, as-of, actions; `flush` for tables and charts. |
| `Panel`, `PanelHeader`, `PanelLink` | panel.tsx | The round-2 card; still fine to use. |
| `Stat`, `StatGrid` | stat.tsx | KPI tiles with hairlines between them (label, figure, change, line). |
| `DataTable` | data-table.tsx | Sticky header (and first column), right-aligned figures, sortable headers, hover rows, cut cells with a title, empty columns hidden, phone cards. Sorting in data-table-sort.ts (tested). |
| `WideTable` | wide-table.tsx | Wrap a hand-made table to get phone cards and the six-column cap. |
| `Delta` | delta.tsx | A change: ▲▼, signed percent, up/down colour, one line. |
| `Pill` | pill.tsx | Status badge. One size, never wraps, fixed minimum width. |
| `SegmentedControl` | segmented.tsx | Pick one of a few views (replaces rows of chips). Arrow keys move. Scroll shadows on a phone. |
| `Tooltip` | tooltip.tsx | Hover/focus tip. For a tap-to-open explanation use `InfoPop`. |
| `chartAxis`, `chartGrid`, `chartTooltip`, `chartColors`, `ChartFrame` | chart-frame.tsx | Spread into recharts parts. styles.css also styles every existing chart's ticks, grid and tooltip. |
| `useScrollShadows`, `scrollRow` | scroll-shadows.ts | Edge fades and ‹ › for rows that scroll sideways (the "On this page" bar). |
| `Status`, `Skeleton`, `EmptyState`, `ErrorState` | status.tsx, states.tsx | Loading, empty and failed, one way. |
| `Fold`, `InfoPop`, `AnswerLine` | fold.tsx, info-pop.tsx, answer-line.tsx | Rounds 1–2. Research folds stay closed. |

## Formatting (format.ts, tested in format.test.ts)

`fmtPrice` (4 decimals under 20, 2 from 20), `fmtPct` (signed, true minus), `fmtInt`, `fmtCompact` (1.2K / 3.4M /
1.2B / 2T), `fmtUsd`, `toneOf` / `arrowFor`, `agoShort`, `marketClock` (US market open/closed and next open from the
exchange calendar), and `fundLabel` (a fund shown under an index's name says it is the fund: "S&P 500 fund").
Formatting never changes a figure, only how it is written; a missing figure is "–".

## App shell (../app-shell.tsx, ../desk.tsx)

Sidebar (label-only items, group icons, folds to an icon rail, kept in `pulse-desk-rail`), header (breadcrumb, search,
market / freshness / feed-health chips, daily check, refresh), the "On this page" tab bar, page width capped at
`--page-max`, footer with sources and "not advice", and `Pulse Desk · <page>` as the browser tab title.
