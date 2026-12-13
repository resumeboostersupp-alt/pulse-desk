// node --test scripts/vercel-asset-routes.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixAssetRoutes, MISS_CACHE } from "./vercel-asset-routes.mjs";

const LONG = "public, max-age=31536000, immutable";
/** The shape Nitro's Vercel preset writes (read from its generateBuildConfig, 3.0.260610-beta). */
const nitroConfig = () => ({
  version: 3,
  routes: [
    { src: "/assets/(.*)", headers: { "cache-control": LONG } },
    { src: "/assets/(.*)", headers: { "cache-control": "public,max-age=31536000,immutable" }, continue: true },
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/__server" },
  ],
});

test("a missing file under /assets/ answers 404 with no-store, before the server function", () => {
  const { config, moved } = fixAssetRoutes(nitroConfig());
  assert.deepEqual(moved, ["/assets/(.*)"]);
  const r = config.routes;
  const fsAt = r.findIndex((x) => x.handle === "filesystem");
  assert.equal(fsAt, 0, "no long-cache rule is left before the file lookup");
  assert.deepEqual(r[fsAt + 1], { src: "/assets/(.*)", status: 404, headers: { "cache-control": MISS_CACHE } });
  const fallback = r.findIndex((x) => x.dest === "/__server");
  assert.ok(fallback > fsAt + 1, "the miss rule comes before the catch-all");
});

test("the year-long cache is given only in the hit phase, to a file that was found", () => {
  const { config } = fixAssetRoutes(nitroConfig());
  const r = config.routes;
  const hitAt = r.findIndex((x) => x.handle === "hit");
  assert.ok(hitAt > r.findIndex((x) => x.dest === "/__server"));
  assert.deepEqual(r.slice(hitAt + 1), [{ src: "/assets/(.*)", headers: { "cache-control": LONG }, continue: true }]);
  for (const route of r.slice(0, hitAt)) assert.ok(!/immutable/.test(JSON.stringify(route)), "immutable appears nowhere before the hit phase");
});

test("running it twice changes nothing more", () => {
  const once = fixAssetRoutes(nitroConfig()).config;
  const twice = fixAssetRoutes(once);
  assert.deepEqual(twice.moved, []);
  assert.deepEqual(twice.config, once);
});

test("other rules are left alone: redirects, whole-site rules, other headers on the same rule", () => {
  const cfg = {
    routes: [
      { src: "/old", status: 308, headers: { Location: "/new" } },
      { src: "/(.*)", headers: { "cache-control": LONG }, continue: true },
      { src: "/assets/(.*)", headers: { "Cache-Control": LONG, "x-extra": "1" } },
      { src: "/short/(.*)", headers: { "cache-control": "public, max-age=60" } },
      { handle: "filesystem" },
      { src: "/(.*)", dest: "/__server" },
      { handle: "hit" },
      { src: "/x", headers: { a: "b" }, continue: true },
    ],
  };
  const { config, moved } = fixAssetRoutes(cfg);
  assert.deepEqual(moved, ["/assets/(.*)"]);
  const r = config.routes;
  assert.deepEqual(r[0], cfg.routes[0]);
  assert.deepEqual(r[1], cfg.routes[1], "a whole-site rule is never turned into a 404");
  assert.deepEqual(r[2], { src: "/assets/(.*)", headers: { "x-extra": "1" }, continue: true });
  assert.deepEqual(r[3], cfg.routes[3]);
  assert.equal(r.filter((x) => x.handle === "hit").length, 1);
  assert.deepEqual(r.at(-1), { src: "/x", headers: { a: "b" }, continue: true });
  assert.equal(r.filter((x) => x.status === 404).length, 1);
});

test("a config with no file lookup step, or no routes, is returned as it was", () => {
  const a = { routes: [{ src: "/assets/(.*)", headers: { "cache-control": LONG } }] };
  assert.equal(fixAssetRoutes(a).config, a);
  const b = { version: 3 };
  assert.equal(fixAssetRoutes(b).config, b);
});
