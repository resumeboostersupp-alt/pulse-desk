// audit15 (tabs34's data fault 1): a server function's "unavailable" text is a plain sentence, never the raw error.
// Before, about 80 server functions returned `error.message` as their unavailable text; the pages no longer print it,
// but the hover title still carried it, and a raw database or network error can name a table, a column, a host or a
// key's name. The detail now goes to the server's own log (where the integrator reads it), and the page gets the
// function's plain fallback sentence. Pure apart from the one log line.

/** The longest detail kept in the log line. */
export const LOG_DETAIL_MAX = 300;

/**
 * The plain sentence a page may show for a failed read, logging the error's own text on the server under `where`.
 * `fallback` is the function's existing plain sentence ("The database did not answer."). Never returns the error's text.
 */
export function plainUnavailable(error: unknown, fallback: string, where = "server function", log: (line: string) => void = (line) => console.error(line)): string {
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : error == null ? "" : String(error);
  try {
    log(`[unavailable] ${where}: ${detail.slice(0, LOG_DETAIL_MAX) || "(no message)"}`);
  } catch {
    // a failed log never changes the answer
  }
  return fallback;
}
