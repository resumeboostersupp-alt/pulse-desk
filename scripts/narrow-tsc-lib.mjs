// weak1 (W5): which files a narrow typecheck must cover, and the throwaway tsconfig that checks only them (with what
// they import). Pure; scripts/narrow-tsc.mjs runs it, scripts/hooks/pre-push calls that before every push.

/** The TypeScript files among `git diff --name-status` lines: added, changed, renamed or copied; tests included. */
export function changedTsFiles(nameStatus) {
  const out = new Set();
  for (const line of String(nameStatus ?? "").split("\n")) {
    const parts = line.trim().split("\t");
    if (parts.length < 2) continue;
    const status = parts[0][0];
    if (status === "D") continue;
    const file = parts[parts.length - 1];
    if (/\.(ts|tsx|mts|cts)$/.test(file) && !/\.d\.ts$/.test(file) && !file.startsWith("node_modules/")) out.add(file);
  }
  return [...out].sort();
}

/**
 * A tsconfig that extends the project's and checks only `files` (and their imports). A file route's path and its
 * `server` handlers are typed by the generated route tree, so a changed file under src/routes/ brings
 * src/routeTree.gen.ts in (about a minute: it imports every route); without it a correct route reads as an error.
 */
export function narrowConfig(files) {
  const withTree = files.some((f) => f.startsWith("src/routes/") && f !== "src/routes/__root.tsx") && !files.includes("src/routeTree.gen.ts");
  return { extends: "./tsconfig.json", compilerOptions: { noEmit: true, incremental: false }, include: [], files: withTree ? [...files, "src/routeTree.gen.ts"] : files };
}
