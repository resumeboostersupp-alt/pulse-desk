// The table that leads "What passed a test" (insights round, stage B): every test that passed or passed in part,
// in its results file's own words, from loadRegister. Rules in src/lib/passed-table.ts.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadRegister } from "@/lib/model.functions";
import { passedHeadline, passedTable, type PassedRow, type PassedTable as Table } from "@/lib/passed-table";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { Pill } from "@/components/ui/pill";
import { SiteLink, TestLink } from "@/components/ui/site-link";
import { SIGNALS_REGISTRY } from "@/lib/signals/registry";
import { pageTitle, type Tab } from "@/lib/nav";
import { usedOn } from "@/lib/tabs2-a";

function Row({ r }: { r: PassedRow }) {
  return (
    <li className="border-t border-border px-4 py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-sm font-medium">{r.title}</span>
        <span className="ml-auto"><Pill tone={r.verdict === "passed" ? "up" : "accent"}>{r.verdict}</Pill></span>
      </div>
      {r.found && <p className="mt-0.5 text-sm text-muted">{r.found}</p>}
      {r.verdict === "passed in part" && r.passedParts.length > 0 && (
        <p className="mt-0.5 text-xs text-muted">What passed: {r.passedParts.slice(0, 4).join("; ")}{r.passedParts.length > 4 ? `; and ${r.passedParts.length - 4} more` : ""}.{r.notParts ? ` ${r.notParts} ${r.notParts === 1 ? "part" : "parts"} did not.` : ""}</p>
      )}
      <p className="mt-0.5 text-xs text-muted">Written down {r.date} · <TestLink id={r.id}>the test and its figures</TestLink></p>
      {/* tabs2 A: where a reader meets this test's signal on the site (its "Signals firing" strip). */}
      {(() => {
        const tabs = usedOn(r.id, SIGNALS_REGISTRY);
        return tabs.length ? (
          <p className="mt-0.5 text-xs text-muted">
            Shown on:{" "}
            {tabs.map((t, i) => (
              <span key={t}>
                {i ? " · " : ""}
                <SiteLink to={{ tab: t as Tab }} className="inline-block py-1">{pageTitle(t as Tab)}</SiteLink>
              </span>
            ))}
          </p>
        ) : null;
      })()}
    </li>
  );
}

export function PassedTableView({ table }: { table: Table }) {
  return (
    <section className="rounded-xl border border-border bg-surface" data-passed-table aria-label="Every test that passed">
      <header className="px-4 pt-3">
        <h2 className="text-sm font-medium">Every test that passed</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">{passedHeadline(table)}</p>
      </header>
      {table.passed.length > 0 && <PhoneList first={5} total={table.passed.length} noun="tests that passed" className="mt-2">{table.passed.map((r) => <Row key={r.id} r={r} />)}</PhoneList>}
      {table.part.length > 0 && (
        <Fold summary={`Passed in part (${table.part.length})`} hint="what passed and what did not" className="border-t border-border">
          <ul>{table.part.map((r) => <Row key={r.id} r={r} />)}</ul>
        </Fold>
      )}
    </section>
  );
}

export function PassedTablePanel() {
  const read = useServerFn(loadRegister);
  const [table, setTable] = useState<Table | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    read()
      .then((tests) => live && setTable(tests ? passedTable(tests) : null))
      .catch(() => live && setTable(null));
    return () => {
      live = false;
    };
  }, [read]);
  // tabs24: held a screen while read, like What holds up above it (works/all after tabs23).
  if (table === undefined) return <p className="min-h-[100dvh] text-sm text-muted" role="status">Reading the tests that passed…</p>;
  if (table === null) return <p className="text-sm text-muted">The list of tests that passed could not be read. Every test is on the Model tab.</p>;
  return <PassedTableView table={table} />;
}
