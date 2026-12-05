// The few plain pages the lock shows before anyone is signed in: the code form (for the site and for connecting
// Claude), and the "not set up yet" page. Self-contained HTML with no scripts, so they work before the app loads.

export function escapeHtml(text: string): string {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export const PAGE_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'",
};

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${escapeHtml(title)}</title><style>
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f4f6f2;color:#1b211c;display:flex;min-height:100vh;align-items:center;justify-content:center}
@media (prefers-color-scheme:dark){body{background:#101411;color:#e6ebe4}input{background:#1a201b;color:#e6ebe4;border-color:#3a443b}}
main{width:min(92vw,380px);padding:28px}h1{font-size:1.35rem;margin:0 0 6px}p{line-height:1.45;margin:6px 0 14px;opacity:.85}
label{display:block;font-size:.9rem;margin-bottom:6px}input{width:100%;box-sizing:border-box;font-size:1.05rem;padding:11px 12px;border:1px solid #c8d0c6;border-radius:8px;letter-spacing:.04em}
button{margin-top:14px;width:100%;font-size:1rem;padding:11px;border:0;border-radius:8px;background:#2f6b3f;color:#fff;cursor:pointer}
.err{color:#b3261e;font-size:.92rem}.small{font-size:.82rem;opacity:.7}
</style></head><body><main>${body}</main></body></html>`;
}

export function loginPage(opts: { next: string; error?: string | null }): string {
  return shell(
    "Pulse Desk — sign in",
    `<h1>Pulse Desk</h1><p>This site is private. Enter your family access code.</p>
${opts.error ? `<p class="err" role="alert">${escapeHtml(opts.error)}</p>` : ""}
<form method="post" action="/login" autocomplete="off">
<input type="hidden" name="next" value="${escapeHtml(opts.next)}">
<label for="code">Access code</label>
<input id="code" name="code" type="password" required autofocus autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="200">
<button type="submit">Sign in</button></form>`,
  );
}

export function authorizePage(opts: { clientName: string; params: Record<string, string>; error?: string | null }): string {
  const hidden = Object.entries(opts.params)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join("");
  return shell(
    "Pulse Desk — connect",
    `<h1>Connect to Pulse Desk</h1><p><b>${escapeHtml(opts.clientName)}</b> is asking to read Pulse Desk for you. It can only read; it cannot change anything.</p>
${opts.error ? `<p class="err" role="alert">${escapeHtml(opts.error)}</p>` : ""}
<form method="post" action="/oauth/authorize" autocomplete="off">${hidden}
<label for="code">Your family access code</label>
<input id="code" name="access_code" type="password" required autofocus autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="200">
<button type="submit">Allow read-only access</button></form>
<p class="small">Only enter your code if you started connecting Pulse Desk yourself just now.</p>`,
  );
}

export function messagePage(title: string, text: string): string {
  return shell(`Pulse Desk — ${title}`, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>`);
}

export const NOT_SET_UP_TEXT = "Access is not set up yet. The site owner needs to add the family access list before anyone can sign in.";
