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

## Dashboard layer (UI round 5, 2026-12-08)

| Piece | File | Use |
| --- | --- | --- |
| `DeskLayoutProvider`, `DeskGrid`, `DeskCard`, `FreshChip` | desk-grid.tsx | The 12-column grid from 1280 px. Each card: width (⅓ ½ ⅔ full), fold, pin to My desk, kept per tab in localStorage (`pulse-desk-layout-v1`); one freshness chip (Live / Delayed N min / Updated N min ago / Stale since); `cap` boxes a very tall card with "Show the whole card". Rules in src/lib/desk-layout.ts (tested). |
| Card catalog | ../desk.tsx `deskCards` | Every grid card by `tab:id`; the same entry draws it on its tab and on My desk (../my-desk.tsx). |
| `KpiRow` | kpi-row.tsx | 4–6 tiles: figure, day change, day sparkline (DaySpark), as-of. Price pages fill it from the board (../board-kpis.tsx, src/lib/kpi.ts). |
| `WindowedTable`, `useRowWindow` | windowed-table.tsx, use-row-window.ts | Past 300 rows only the rows in view are drawn; every row stays in the data. |
| `useTableKeys` | table-keys.ts | One listener on `<main>`: j/k/↑/↓ between rows of any table, Home/End, Enter opens the row's first link or button. |
| `PageTabs` | page-tabs.tsx | Tabs inside a page (the market page); panels stay mounted; open tab in the address; a jump to a heading in a closed tab opens it. |
| Density | `DensityToggle` in ../my-desk.tsx | `html[data-density]` compact / comfortable (row padding and grid gap). |

## Page pattern: sub-tabs, compact rows, the detail drawer (nav2, 2026-12-09)

Owner: "have to scroll too much". A tab's sections are sub-tabs under its header, one on screen at a time; "Everything"
is the old long view. The list of every tab's sub-tabs is `src/lib/page-views.ts` (tested in page-views.test.ts).

| Piece | File | Use |
| --- | --- | --- |
| `PageViewsProvider` | page-views.tsx | Once, in ../desk.tsx. Holds the open sub-tab: `?v=` in the address, remembered per tab (`pulse-desk-views`), keys 1–9 and 0, old `#anchors`. |
| `ViewBar` | page-views.tsx | The sticky sub-tab row. Put it right under the page's header, as a direct child of the page's tall column (else it cannot stick). |
| `View k="key"` | page-views.tsx | A section. Mounted always, shown when its sub-tab or Everything is open. `k="a b"` shows it on two sub-tabs. |
| `usePageView().all` | page-views.tsx | True on Everything (and on a page with no sub-tabs): a part with a compact form draws its long one. |
| `openPanel(key)`, `requestView(tab, key)` | page-views.tsx | Open a sub-tab from a button, or from a link to another tab. |
| `RowList`, `DetailDrawer` | detail-drawer.tsx | One line per item over a right-hand panel with the whole card. Esc closes, ↑ ↓ (j k) move between items. |
| `Boxed` | page-views.tsx | A long list that scrolls inside its own box (a labelled, focusable region) while a sub-tab is open; a plain div on Everything and on pages without sub-tabs. `max` is its height in vh. |
| `UntestedChip` | untested-chip.tsx | A note a page repeats ("Untested — shown as context…") as a chip: the word in view, the whole sentence on hover, focus and for screen readers. The first mention on a page stays in full. |
| `BackToTop` | page-views.tsx | The "Top" button, drawn once by the desk. |

Adding sub-tabs to a tab: list them in `PAGE_VIEWS` (default first choice = the tab's most wanted part), wrap each
section in `<View>`, place `<ViewBar />`, and for a dashboard-grid tab map its cards under `cards`. Never use the key
`all`. An element id that old links point at goes under the sub-tab's `anchors`.
