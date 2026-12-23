// The Glossary page (plain reading, 2026-12-12): every term of art the site shows, in 20 words or fewer with one
// worked example, grouped and searchable. The same entries are what <Term> shows on hover. Also lists the fixed
// trust phrases and how the scale words are chosen, so a reader can see there is nothing behind them but the rules.
import { useEffect, useMemo, useState } from "react";
import { GLOSSARY, GLOSSARY_GROUPS, searchGlossary } from "@/lib/plain/glossary";
import { TRUST_KINDS, TRUST_WORDS } from "@/lib/plain/trust";
import { RANGE_CUTS, RATIO_CUTS, SCALE_WORDS, scaleAgainstUsual } from "@/lib/plain/scale";
import { NO_YARDSTICK } from "@/lib/plain/config";
import { PageHeader } from "@/components/ui/page-header";
import { ScaleBar } from "@/components/plain/plain";
import { glossaryAnchor } from "@/lib/tabs2-b";

/** tabs33: words each group shows on a phone before its "Show all" button (the page was 15,938 px tall at 360 px). */
export const GLOSSARY_PHONE_ROWS = 3;

const TONE = { up: "text-up", accent: "text-primary", down: "text-down", muted: "text-muted" } as const;

export function GlossaryPage() {
  const [q, setQ] = useState("");
  const found = useMemo(() => searchGlossary(q), [q]);
  // tabs33: groups opened in full on a phone (a jump link, a link to a word, or the group's own button opens one).
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const openGroup = (group: string) => setOpen((cur) => (cur.has(group) ? cur : new Set([...cur, group])));
  useEffect(() => {
    // A link to one word (#term-…) opens its group, so the word is on the page to scroll to.
    const fromHash = () => {
      const id = window.location.hash.replace(/^#term-/, "");
      const hit = id && id !== window.location.hash ? GLOSSARY.find((g) => g.id === id) : null;
      if (hit) openGroup(hit.group);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  return (
    <div className="space-y-5" data-glossary="">
      <PageHeader title="Glossary" what={`${GLOSSARY.length} special words the site uses, each in plain language with one worked example. Hover, tap or tab to any dotted-underlined word on any page to see the same definition.`} />
      <label className="block max-w-md text-sm">
        <span className="t-label text-muted">Find a word</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="days to cover, put, session…" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm" />
      </label>
      <p className="text-xs text-muted" role="status">{q.trim() ? `${found.length} of ${GLOSSARY.length} words match.` : `${GLOSSARY.length} words in ${GLOSSARY_GROUPS.length} groups.`}</p>
      {/* tabs2 B: one row that jumps to each group with a match (the page is about 15,000 px on a phone). */}
      <nav aria-label="Jump to a group" className="flex flex-wrap gap-1.5">
        {GLOSSARY_GROUPS.filter((g) => found.some((x) => x.group === g)).map((g) => (
          <a key={g} href={`#${glossaryAnchor(g)}`} onClick={() => openGroup(g)} className="inline-flex min-h-9 items-center rounded-full border border-border px-3 text-xs text-muted hover:bg-surface-2 hover:text-fg">
            {g}
          </a>
        ))}
      </nav>
      {GLOSSARY_GROUPS.map((group) => {
        const rows = found.filter((g) => g.group === group);
        if (!rows.length) return null;
        // A search shows every match; otherwise a phone shows the group's first words until it is opened.
        const whole = !!q.trim() || open.has(group);
        return (
          <section key={group} id={glossaryAnchor(group)} aria-label={group} className="scroll-mt-28 rounded-xl border border-border bg-surface">
            <h2 className="t-h3 border-b border-border px-4 py-2">{group}</h2>
            <dl className={`divide-y divide-border ${whole ? "" : "max-sm:[&>div:nth-child(n+4)]:hidden"}`}>
              {rows.map((g) => (
                <div key={g.id} id={`term-${g.id}`} className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[14rem_minmax(0,1fr)]">
                  <dt className="font-medium">
                    {g.term}
                    {g.aliases.length > 0 && <span className="block text-xs font-normal text-muted">also: {g.aliases.join(", ")}</span>}
                  </dt>
                  <dd className="text-sm">
                    {g.plain}
                    <span className="mt-0.5 block text-xs text-muted">Example: {g.example}</span>
                  </dd>
                </div>
              ))}
            </dl>
            {!whole && rows.length > GLOSSARY_PHONE_ROWS ? (
              <button type="button" onClick={() => openGroup(group)} className="min-h-11 w-full border-t border-border px-4 text-left text-sm text-primary sm:hidden" data-glossary-more="">
                Show all {rows.length} words in {group}
              </button>
            ) : null}
          </section>
        );
      })}
      {!found.length && <p className="text-sm text-muted">No word matches "{q}". Try a shorter word.</p>}

      <section aria-label="How much to trust a reading" className="rounded-xl border border-border bg-surface">
        <h2 className="t-h3 border-b border-border px-4 py-2">How much to trust a reading: the seven phrases</h2>
        <p className="px-4 pt-2 text-sm text-muted">Every reading on the site ends with one of these. The phrase comes from the test's recorded verdict and is never typed in by hand. A phrase that says "passed" always names what passed.</p>
        <ul className="divide-y divide-border">
          {TRUST_KINDS.map((k) => (
            <li key={k} className="px-4 py-2.5 text-sm">
              <span className={`font-medium ${TONE[TRUST_WORDS[k].tone]}`}><span aria-hidden="true">{TRUST_WORDS[k].mark} </span>{TRUST_WORDS[k].phrase}</span>
              <span className="block text-muted">{TRUST_WORDS[k].line}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="How the scale words are chosen" className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">
        <h2 className="t-h3">How the scale words are chosen</h2>
        <p className="mt-1 text-muted">
          A scale bar shows where a reading sits. The words beside it are fixed: against a stored usual level, under {RATIO_CUTS[0]} times is "{SCALE_WORDS[0]}", under {RATIO_CUTS[1]} is "{SCALE_WORDS[1]}", up to {RATIO_CUTS[2]} is "{SCALE_WORDS[2]}", up to {RATIO_CUTS[3]} is "{SCALE_WORDS[3]}" and above that is "{SCALE_WORDS[4]}". Between a stored low and high the cut points are {RANGE_CUTS.map((c) => `${c * 100}%`).join(", ")} of the way along. Where the site holds no usual level for a figure it says "{NO_YARDSTICK}" and shows no word: it never guesses one.
        </p>
        <div className="mt-2 grid gap-1 sm:grid-cols-2">
          {[40, 70, 100, 160, 300].map((v) => <ScaleBar key={v} scale={scaleAgainstUsual(v, 100, "from zero (left) to four times usual (right); the tick is the usual level")} label={`${v / 100} times usual`} />)}
        </div>
      </section>
    </div>
  );
}
