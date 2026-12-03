import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadTestDetail, type TestDetail } from "@/lib/model.functions";
import { Fold } from "@/components/ui/fold";
import { columnsOf, cutList, isFlatRow, isSimple, plainKey, plainValue, type Trimmed } from "@/lib/test-figures";

// One safe way to print any stored object: a small table of "name in plain words -> value". Numbers are rounded only
// for reading, empty values print as a dash, a list of like rows prints as a table, and deep detail is folded.

const SHOW_ROWS = 40;
const MAX_NEST = 6;

function Note({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;
  return (
    <p className="mt-1 text-xs text-muted">
      Showing {shown.toLocaleString("en-US")} of {total.toLocaleString("en-US")}; the rest are in the file.
    </p>
  );
}

function RowsTable({ rows, total }: { rows: Array<Record<string, null | string | number | boolean>>; total: number }) {
  const shown = rows.slice(0, SHOW_ROWS);
  const cols = columnsOf(shown);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              {cols.map((c) => (
                <th key={c} className="py-1 pr-3 align-bottom font-medium">
                  {plainKey(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={i} className="border-t border-border align-top">
                {cols.map((c) => (
                  <td key={c} className={`py-1 pr-3 ${typeof row[c] === "number" ? "font-mono" : ""}`}>
                    {plainValue(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note shown={shown.length} total={total} />
    </div>
  );
}

function List({ rows, total, depth }: { rows: Trimmed[]; total: number; depth: number }) {
  if (rows.length === 0) return <span className="text-muted">–</span>;
  if (rows.every(isSimple)) {
    const shown = rows.slice(0, SHOW_ROWS);
    const long = shown.some((v) => typeof v === "string" && v.length > 60);
    return (
      <div>
        {long ? (
          <ul className="list-disc space-y-1 pl-5">
            {shown.map((v, i) => (
              <li key={i}>{plainValue(v)}</li>
            ))}
          </ul>
        ) : (
          <span className="break-words">{shown.map(plainValue).join(", ")}</span>
        )}
        <Note shown={shown.length} total={total} />
      </div>
    );
  }
  if (rows.every(isFlatRow)) return <RowsTable rows={rows as Array<Record<string, null | string | number | boolean>>} total={total} />;
  const shown = rows.slice(0, SHOW_ROWS);
  return (
    <div className="space-y-2">
      {shown.map((v, i) => (
        <div key={i} className="rounded-lg border border-border px-2 py-1.5">
          <p className="text-xs text-muted">Item {i + 1}</p>
          <Figures value={v} depth={depth + 1} />
        </div>
      ))}
      <Note shown={shown.length} total={total} />
    </div>
  );
}

/**
 * Any stored value, printed safely. `value` should already be page-sized (see trimFigures); anything that is not a
 * word, a number, a list or a group of named values prints as a dash.
 */
export function Figures({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (isSimple(value)) return <span className={`break-words ${typeof value === "number" ? "font-mono" : ""}`}>{plainValue(value)}</span>;
  if (typeof value !== "object") return <span className="text-muted">–</span>;
  if (depth > MAX_NEST) return <span className="text-muted">More detail is in the file.</span>;
  const cut = cutList(value as Trimmed);
  if (cut) return <List rows={cut.rows} total={cut.total} depth={depth} />;
  if (Array.isArray(value)) return <List rows={value as Trimmed[]} total={value.length} depth={depth} />;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined && typeof v !== "function");
  if (entries.length === 0) return <span className="text-muted">–</span>;
  return (
    <dl className="divide-y divide-border">
      {entries.map(([key, v]) => {
        const simple = isSimple(v);
        const short = simple && String(v ?? "").length <= 48;
        return (
          <div key={key} className={short ? "flex flex-wrap items-baseline justify-between gap-x-4 py-1" : "py-1.5"}>
            <dt className="text-xs text-muted">{plainKey(key)}</dt>
            <dd className={`min-w-0 text-sm ${short ? "text-right" : simple ? "mt-0.5" : "mt-1 border-l border-border pl-3"}`}>
              <Figures value={v} depth={depth + 1} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** One labelled part of a register entry: a sentence, a list of sentences, or a group of named values. */
function Part({ label, value }: { label: string; value: Trimmed }) {
  return (
    <div className="mt-2 text-xs text-muted">
      <p className="font-medium">{label}</p>
      {typeof value === "string" ? <p className="mt-0.5 whitespace-pre-line break-words">{value}</p> : <div className="mt-0.5"><Figures value={value} /></div>}
    </div>
  );
}

/**
 * What a registered test wrote down beyond its claim (what passes, what kills it, the placebo, amendments and the
 * rest), and every figure in its results file. Read from the server only once `open` is true, so a closed fold
 * costs nothing.
 */
export function TestDetailView({ id, open, figuresOnly = false }: { id: string; open: boolean; figuresOnly?: boolean }) {
  const fetchDetail = useServerFn(loadTestDetail);
  const [detail, setDetail] = useState<TestDetail | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setDetail(undefined);
    fetchDetail({ data: { id } })
      .then((d) => live && setDetail(d))
      .catch(() => live && setDetail(null));
    return () => {
      live = false;
    };
  }, [fetchDetail, id, open, attempt]);
  if (!open) return null;
  if (detail === undefined) return <p className="mt-2 text-xs text-muted">Reading what was registered and the results file…</p>;
  if (detail === null)
    return (
      <p className="mt-2 text-xs text-muted">
        The registered detail and the results file could not be read just now.{" "}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
          Try again
        </button>
      </p>
    );
  const plain = detail.registered.filter((f) => !f.amendment);
  const amendments = detail.registered.filter((f) => f.amendment);
  const named = detail.figures != null && typeof detail.figures === "object" && !Array.isArray(detail.figures) ? (detail.figures as Record<string, Trimmed>).registerId : null;
  const otherTest = !figuresOnly && typeof named === "string" && named !== id;
  return (
    <>
      {!figuresOnly && plain.length > 0 && (
        <Fold summary="What was written down before the data was read" hint={`${plain.length} ${plain.length === 1 ? "part" : "parts"}`} className="mt-3" inset>
          <p className="text-xs text-muted">Copied from the register as it was written. Nothing here was changed after the result came in, except where an amendment below says so.</p>
          {plain.map((f) => (
            <Part key={f.key} label={f.label} value={f.value} />
          ))}
        </Fold>
      )}
      {!figuresOnly && amendments.length > 0 && (
        <Fold summary="Amendments" hint={`${amendments.length}; changes to the test written into the register after it was first registered`} className="mt-3" inset>
          {amendments.map((f) => (
            <Part key={f.key} label={f.label} value={f.value} />
          ))}
        </Fold>
      )}
      {detail.figures != null ? (
        <Fold summary={figuresOnly ? "All figures from this check's results file" : "All figures from this test's results file"} hint={detail.file ?? undefined} className="mt-3" inset>
          <p className="text-xs text-muted">
            Everything the file holds, as the test wrote it. Names are the file's own field names spelled out; numbers are rounded for reading only. Lists longer than {detail.rowCap} rows show their first {detail.rowCap} and say how many there are.
            {detail.cutHard ? " This file is large, so its lists are cut shorter than usual here; the whole of it is in the file." : ""}
            {otherTest ? ` This file names another test (${named}), so its figures are not this test's result.` : ""}
          </p>
          <div className="mt-2">
            <Figures value={detail.figures} />
          </div>
        </Fold>
      ) : (
        <p className="mt-2 text-xs text-muted">{detail.file ? "Its results file could not be opened just now." : "No results file is kept for this one, so there are no further figures to show."}</p>
      )}
    </>
  );
}
