import { useEffect, useState } from "react";

// "Signed in as X · Sign out", small, in the bottom-left corner. It asks the site lock who is signed in
// (/family/whoami, answered by server/middleware/family-gate.ts) and shows nothing when the lock is off (local
// development) or the answer does not come.
export function FamilyBadge() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/family/whoami", { credentials: "same-origin", headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { name?: unknown } | null) => {
        if (live && body && typeof body.name === "string") setName(body.name);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!name) return null;
  return (
    <form
      method="post"
      action="/logout"
      className="fixed bottom-2 left-2 z-50 flex items-center gap-1 rounded-md border border-border bg-background/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm backdrop-blur"
    >
      <span>
        Signed in as <span className="font-medium text-foreground">{name}</span>
      </span>
      <span aria-hidden>·</span>
      <button type="submit" className="underline underline-offset-2 hover:text-foreground">
        Sign out
      </button>
    </form>
  );
}
