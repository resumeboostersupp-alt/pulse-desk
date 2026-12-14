// The weather switch (owner 2026-12-14, "yes switch the weather desk"): the Iowa mesonet is gated like every other
// refused host, no step or connection names it, and no source file builds a URL on it. No network.
//
//   node --experimental-strip-types --test src/lib/weather-switch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gatedHost, refusedHost } from "./ingest/refused-hosts.ts";
import { STEP_PLAN, hostsOf, SHARED_HOSTS } from "./jobs/lanes.ts";
import { CONNECTIONS } from "./connections.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOST = ["mesonet", "agron", "iastate", "edu"].join(".");

/** A URL on the retired host, or a request built from its name: what no source file may contain. */
export const buildsRetiredUrl = (text: string) => /https?:\/\/(?:[a-z0-9-]+\.)*iastate\.edu\b/i.test(text) || /mesonet\.agron\.iastate\.edu\//i.test(text) || /iastate\.edu\/json\/cli\.py/i.test(text);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".") && name !== ".github") continue;
    const path = `${dir}/${name}`;
    const st = statSync(path);
    if (st.isDirectory()) files(path, out);
    else if (/\.(ts|tsx|mjs|js|cjs|json|ya?ml|sh|sql)$/.test(name)) out.push(path);
  }
  return out;
}

test("the guard catches the old reads (a copy of the line the switch removed)", () => {
  const old = "const data = (await getJson(`https://" + HOST + "/json/cli.py?station=${station}&year=${y}`))";
  assert.equal(buildsRetiredUrl(old), true);
  assert.equal(buildsRetiredUrl(`{ host: "${HOST}", scope: "everywhere" }`), false, "naming the host in the refused list is not a URL");
});

test("no source file builds a URL on the retired mesonet host", () => {
  const hits: string[] = [];
  for (const dir of ["src", "server", "scripts", ".github", "migrations"]) {
    let list: string[] = [];
    try { list = files(`${ROOT}${dir}`); } catch { continue; }
    for (const path of list) {
      if (/\.test\.(ts|mjs)$/.test(path)) continue;
      if (buildsRetiredUrl(readFileSync(path, "utf8"))) hits.push(path.slice(ROOT.length));
    }
  }
  assert.deepEqual(hits, []);
});

test("the mesonet is gated everywhere, with the day and the owner's decision", () => {
  const r = gatedHost(HOST);
  assert.ok(r);
  assert.equal(r.scope, "everywhere");
  assert.equal(r.since, "2026-12-14");
  assert.match(r.why, /yes switch the weather desk/);
  assert.equal(refusedHost(HOST)?.gate, true);
});

test("no collector step, shared host or connection names the mesonet; the weather steps name the new hosts", () => {
  for (const step of Object.keys(STEP_PLAN)) assert.ok(!hostsOf(step).includes(HOST), step);
  assert.ok(!(HOST in SHARED_HOSTS));
  assert.ok(!CONNECTIONS.some((c) => c.host === HOST || String(c.probe ?? "").includes(HOST)));
  for (const step of ["crowd", "weather forward", "page answers"]) {
    assert.ok(hostsOf(step).includes("api.weather.gov"), step);
    assert.ok(hostsOf(step).includes("www.ncei.noaa.gov"), step);
  }
});
