import { test } from "node:test";
import assert from "node:assert/strict";
import { FetchMemo, memoInstalled, outsideTtl, shareable, withFetchMemo } from "./fetch-memo.ts";

/** A stand-in network: counts requests per URL, answers after `delay` ms with a body naming the URL and the count. */
function fakeNet(delay = 5) {
  const calls = new Map<string, number>();
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const n = (calls.get(url) ?? 0) + 1;
    calls.set(url, n);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, delay);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(init.signal!.reason);
      });
    });
    if (url.includes("/fail")) throw new TypeError("fetch failed");
    const status = url.includes("/busy") ? 429 : url.includes("/broken") ? 500 : url.includes("/empty") ? 204 : 200;
    return new Response(status === 204 ? null : JSON.stringify({ url, n, method: init?.method ?? "GET" }), { status, headers: { "content-type": "application/json", "last-modified": "Mon, 01 Dec 2026 00:00:00 GMT", "content-length": "999" } });
  }) as typeof fetch;
  return { fn, calls, total: () => [...calls.values()].reduce((a, b) => a + b, 0) };
}

/** Puts a fake network in place of the global fetch for the length of `work`, and always puts the real one back. */
async function withNet<T>(net: typeof fetch, work: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = net;
  try {
    return await work();
  } finally {
    globalThis.fetch = real;
  }
}

test("the same URL within a run is one network request, and every caller gets its own full copy", async () => {
  const net = fakeNet();
  await withNet(net.fn, async () => {
    const memo = new FetchMemo();
    await withFetchMemo(memo, async () => {
      const [a, b, c] = await Promise.all([fetch("https://x.test/a"), fetch("https://x.test/a"), fetch(new URL("https://x.test/a"))]);
      assert.equal(net.calls.get("https://x.test/a"), 1);
      assert.deepEqual(await a.json(), { url: "https://x.test/a", n: 1, method: "GET" });
      assert.deepEqual(await b.json(), { url: "https://x.test/a", n: 1, method: "GET" });
      assert.equal((await c.text()).length > 0, true);
      // Reading one copy does not use up another, and a later caller still gets the whole body.
      const d = await fetch("https://x.test/a");
      assert.equal(d.status, 200);
      assert.equal(d.ok, true);
      assert.equal(d.url, "https://x.test/a");
      assert.equal(d.headers.get("last-modified"), "Mon, 01 Dec 2026 00:00:00 GMT");
      // The decoded body is kept, so the wire length would be wrong and is dropped.
      assert.equal(d.headers.get("content-length"), null);
      assert.deepEqual(await d.json(), { url: "https://x.test/a", n: 1, method: "GET" });
      assert.equal(memo.stats.network, 1);
      assert.equal(memo.stats.shared, 3);
    });
  });
});

test("a body is reused only within its time; after that the network is asked again", async () => {
  const net = fakeNet(1);
  let clock = 1_000_000;
  await withNet(net.fn, async () => {
    const memo = new FetchMemo({ ttlMs: () => 60_000, now: () => clock });
    await withFetchMemo(memo, async () => {
      await (await fetch("https://x.test/t")).text();
      clock += 59_000;
      await (await fetch("https://x.test/t")).text();
      assert.equal(net.calls.get("https://x.test/t"), 1);
      clock += 2_000;
      await (await fetch("https://x.test/t")).text();
      assert.equal(net.calls.get("https://x.test/t"), 2);
    });
  });
});

test("POST, credentials, Request objects and no-store requests are never shared", async () => {
  const net = fakeNet(1);
  await withNet(net.fn, async () => {
    const memo = new FetchMemo();
    await withFetchMemo(memo, async () => {
      for (let i = 0; i < 2; i++) {
        await (await fetch("https://x.test/p", { method: "POST", body: "{}" })).text();
        await (await fetch("https://x.test/auth", { headers: { Authorization: "Bearer t" } })).text();
        await (await fetch("https://x.test/cookie", { headers: { Cookie: "a=b" } })).text();
        await (await fetch(new Request("https://x.test/req"))).text();
        await (await fetch("https://x.test/ns", { cache: "no-store" })).text();
      }
    });
    for (const u of ["https://x.test/p", "https://x.test/auth", "https://x.test/cookie", "https://x.test/req", "https://x.test/ns"]) assert.equal(net.calls.get(u), 2, u);
  });
  assert.equal(shareable("https://x.test/a", { headers: { Accept: "text/csv" } })?.key, "GET https://x.test/a text/csv");
  assert.equal(shareable("ftp://x.test/a"), null);
});

test("refusals and failures are remembered too, so a host that said no is not asked again by every question", async () => {
  const net = fakeNet(1);
  let clock = 0;
  await withNet(net.fn, async () => {
    const memo = new FetchMemo({ now: () => clock, failTtlMs: 30_000 });
    await withFetchMemo(memo, async () => {
      for (let i = 0; i < 3; i++) assert.equal((await fetch("https://x.test/busy")).status, 429);
      assert.equal(net.calls.get("https://x.test/busy"), 1);
      for (let i = 0; i < 3; i++) await assert.rejects(fetch("https://x.test/fail"), /fetch failed/);
      assert.equal(net.calls.get("https://x.test/fail"), 1);
      // A failure is kept for the shorter time only.
      clock += 31_000;
      await assert.rejects(fetch("https://x.test/fail"), /fetch failed/);
      assert.equal(net.calls.get("https://x.test/fail"), 2);
      // A response that may not carry a body is rebuilt without one.
      const empty = await fetch("https://x.test/empty");
      assert.equal(empty.status, 204);
      assert.equal(await empty.text(), "");
    });
  });
});

test("one caller giving up rejects only for that caller; the others still get the body", async () => {
  const net = fakeNet(40);
  await withNet(net.fn, async () => {
    const memo = new FetchMemo();
    await withFetchMemo(memo, async () => {
      const quick = fetch("https://x.test/slow", { signal: AbortSignal.timeout(5) });
      const patient = fetch("https://x.test/slow", { signal: AbortSignal.timeout(2000) });
      const none = fetch("https://x.test/slow");
      await assert.rejects(quick, (e: Error) => e.name === "TimeoutError");
      assert.equal((await (await patient).json()).n, 1);
      assert.equal((await (await none).json()).n, 1);
      assert.equal(net.calls.get("https://x.test/slow"), 1);
      // An already-aborted signal is refused at once, without a request.
      const gone = new AbortController();
      gone.abort(new Error("gone"));
      await assert.rejects(fetch("https://x.test/other", { signal: gone.signal }), /gone/);
      assert.equal(net.calls.get("https://x.test/other"), undefined);
    });
  });
});

test("concurrent runs: each run uses its own memo, and a fetch outside every run is never memoised", async () => {
  const net = fakeNet(20);
  await withNet(net.fn, async () => {
    const one = new FetchMemo();
    const two = new FetchMemo();
    let outsideCalls = 0;
    const outside = async () => {
      // Another visitor's request on the same instance, made while both runs are going.
      for (let i = 0; i < 2; i++) {
        outsideCalls += 1;
        await (await fetch("https://x.test/shared")).text();
      }
    };
    const run = (memo: FetchMemo) =>
      withFetchMemo(memo, async () => {
        const bodies = await Promise.all([1, 2, 3].map(async () => (await (await fetch("https://x.test/shared")).json()).n));
        // Each run's own async calls, however deep, keep its memo.
        await new Promise((r) => setTimeout(r, 5));
        const later = await (await fetch("https://x.test/shared")).json();
        return [...bodies, later.n];
      });
    const [a, b] = await Promise.all([run(one), run(two), outside()]);
    // Two runs, two memos: two requests between them. The outside caller made two plain requests of its own.
    assert.equal(outsideCalls, 2);
    assert.equal(net.calls.get("https://x.test/shared"), 4);
    assert.equal(one.stats.network, 1);
    assert.equal(two.stats.network, 1);
    assert.equal(new Set(a).size, 1);
    assert.equal(new Set(b).size, 1);
    // Both runs over: the wrapper is gone and the fake network is the global fetch again.
    assert.equal(memoInstalled(), false);
    assert.equal(globalThis.fetch, net.fn);
  });
});

test("runs sharing one memo share bodies; the wrapper stays installed until the last run ends", async () => {
  const net = fakeNet(15);
  await withNet(net.fn, async () => {
    const memo = new FetchMemo();
    let firstDone = false;
    const first = withFetchMemo(memo, async () => {
      await (await fetch("https://x.test/s")).text();
      firstDone = true;
    });
    const second = withFetchMemo(memo, async () => {
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(firstDone, true);
      // The first run has ended; this one is still inside its own run, so the wrapper is still there.
      assert.equal(memoInstalled(), true);
      await (await fetch("https://x.test/s")).text();
    });
    await Promise.all([first, second]);
    assert.equal(net.calls.get("https://x.test/s"), 1);
    assert.equal(memoInstalled(), false);
  });
});

test("a run that throws still takes the wrapper out, and the error reaches the caller", async () => {
  const net = fakeNet(1);
  await withNet(net.fn, async () => {
    await assert.rejects(
      withFetchMemo(new FetchMemo(), async () => {
        await fetch("https://x.test/a");
        throw new Error("reader blew up");
      }),
      /reader blew up/,
    );
    assert.equal(memoInstalled(), false);
    assert.equal(globalThis.fetch, net.fn);
  });
});

test("nested runs and a stub installed during a run: no request waits on its own entry, and the stub is not overwritten", async () => {
  const net = fakeNet(1);
  await withNet(net.fn, async () => {
    const outer = new FetchMemo();
    const inner = new FetchMemo();
    await withFetchMemo(outer, async () => {
      await withFetchMemo(inner, async () => {
        await (await fetch("https://x.test/n")).text();
      });
      await (await fetch("https://x.test/n")).text();
    });
    // The inner run's memo held the first; the outer run asked once more. Neither hung.
    assert.equal(net.calls.get("https://x.test/n"), 2);

    // A test (or another library) swaps the global fetch while a run is going.
    let stubCalls = 0;
    const stub = (async (input: RequestInfo | URL, init?: RequestInit) => {
      stubCalls += 1;
      return net.fn(input, init);
    }) as typeof fetch;
    await withFetchMemo(new FetchMemo(), async () => {
      globalThis.fetch = stub;
      await (await fetch("https://x.test/z")).text();
    });
    // The run ended, but the global fetch is not the memo's wrapper, so it was left as the stub.
    assert.equal(globalThis.fetch, stub);
    assert.equal(stubCalls, 1);
    globalThis.fetch = net.fn;

    // A wrapper from an earlier run left under a later one (a stub restored the wrapper after the run ended):
    // the later wrapper calls it outside the memo's scope, so it passes through and nothing waits on itself.
    let leftover: typeof fetch | null = null;
    await withFetchMemo(new FetchMemo(), async () => {
      leftover = globalThis.fetch;
    });
    globalThis.fetch = leftover!;
    const memo = new FetchMemo();
    await withFetchMemo(memo, async () => {
      const [a, b] = await Promise.all([fetch("https://x.test/w"), fetch("https://x.test/w")]);
      assert.equal((await a.json()).n, 1);
      assert.equal((await b.json()).n, 1);
    });
    assert.equal(net.calls.get("https://x.test/w"), 1);
  });
});

test("oversized bodies are handed out and then forgotten; the total kept is capped, oldest first", async () => {
  const big = "x".repeat(2000);
  const calls = new Map<string, number>();
  const net = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.set(url, (calls.get(url) ?? 0) + 1);
    return new Response(url.includes("huge") ? big + big : big);
  }) as typeof fetch;
  await withNet(net, async () => {
    const memo = new FetchMemo({ maxBodyBytes: 3000, maxTotalBytes: 5000 });
    await withFetchMemo(memo, async () => {
      assert.equal((await (await fetch("https://x.test/huge")).text()).length, 4000);
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(memo.entries.has("GET https://x.test/huge "), false);
      for (const k of ["a", "b", "c"]) await (await fetch(`https://x.test/${k}`)).text();
      await new Promise((r) => setTimeout(r, 0));
      // Three 2,000-byte bodies do not fit in 5,000: the oldest is dropped on the next request.
      await (await fetch("https://x.test/c")).text();
      assert.ok(memo.heldBytes() <= 5000);
      assert.equal(memo.entries.has("GET https://x.test/a "), false);
      assert.equal(memo.entries.has("GET https://x.test/c "), true);
    });
  });
});

test("slow-changing sources are kept ten minutes, market prices one minute", () => {
  assert.equal(outsideTtl("https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_month.json"), 600_000);
  assert.equal(outsideTtl("https://www.tennisabstract.com/reports/atp_elo_ratings.html"), 600_000);
  assert.equal(outsideTtl("https://api.weather.gov/points/40.7,-73.9"), 600_000);
  assert.equal(outsideTtl("https://api.weather.gov/gridpoints/OKX/33,35"), 60_000);
  assert.equal(outsideTtl("https://www.predictit.org/api/marketdata/all/"), 60_000);
  // An order book is set beside the live quote of the same moment: shared between simultaneous readers only.
  assert.equal(outsideTtl("https://clob.polymarket.com/book?token_id=1"), 10_000);
  assert.equal(outsideTtl("https://data-api.polymarket.com/v2/trades?condition=1"), 60_000);
  assert.equal(outsideTtl("https://www.nhc.noaa.gov/CurrentStorms.json"), 600_000);
  assert.equal(outsideTtl("https://evil-clevelandfed.org.example.com/x"), 60_000);
  assert.equal(outsideTtl("not a url"), 60_000);
});

test("a refusal is kept its full time; any other error status only as long as a failure", async () => {
  const net = fakeNet(1);
  let clock = 0;
  await withNet(net.fn, async () => {
    const memo = new FetchMemo({ now: () => clock, ttlMs: () => 600_000, failTtlMs: 30_000 });
    await withFetchMemo(memo, async () => {
      assert.equal((await fetch("https://x.test/busy")).status, 429);
      assert.equal((await fetch("https://x.test/broken")).status, 500);
      assert.equal((await fetch("https://x.test/ok")).status, 200);
      clock += 31_000;
      // Within the slow host's ten minutes: the refusal and the good body are still remembered, the 500 is not.
      assert.equal((await fetch("https://x.test/busy")).status, 429);
      assert.equal((await fetch("https://x.test/broken")).status, 500);
      assert.equal((await fetch("https://x.test/ok")).status, 200);
      assert.equal(net.calls.get("https://x.test/busy"), 1);
      assert.equal(net.calls.get("https://x.test/broken"), 2);
      assert.equal(net.calls.get("https://x.test/ok"), 1);
    });
  });
});

test("two simultaneous runs on the shared memo, one throwing mid-way: no lost or doubled request, wrapper removed", async () => {
  const net = fakeNet(20);
  const real = globalThis.fetch;
  await withNet(net.fn, async () => {
    const memo = new FetchMemo();
    const a = withFetchMemo(memo, async () => {
      const r = await Promise.all([fetch("https://x.test/s"), fetch("https://x.test/a-only")]);
      return Promise.all(r.map((x) => x.json()));
    });
    const b = withFetchMemo(memo, async () => {
      const r = await fetch("https://x.test/s");
      await r.text();
      throw new Error("run b broke");
    });
    // A fetch made beside both runs, outside either, goes to the network on its own.
    const outside = fetch("https://x.test/s").then((r) => r.json());
    const [ra, rb, ro] = await Promise.allSettled([a, b, outside]);
    assert.equal(ra.status, "fulfilled");
    assert.equal(rb.status, "rejected");
    assert.equal(ro.status, "fulfilled");
    // Run a and run b shared one request for /s; the outside caller made its own.
    assert.equal(net.calls.get("https://x.test/s"), 2);
    assert.equal(net.calls.get("https://x.test/a-only"), 1);
    assert.equal(memoInstalled(), false);
    assert.equal(globalThis.fetch, net.fn);
  });
  assert.equal(globalThis.fetch, real);
});
