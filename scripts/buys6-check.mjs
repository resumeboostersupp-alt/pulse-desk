// buys6: src/lib/buys6/check.server.ts on the stored session, inside one read-only transaction (the database refuses any
// write in it). Counts only. Waits for the database window (the first ten minutes of each half hour).
import pg from "pg";
import { aliasImports } from "../src/lib/test-pglite.ts";

while (new Date().getUTCMinutes() % 30 >= 7) await new Promise((r) => setTimeout(r, 20_000));
aliasImports();
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, (v) => v);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query("begin transaction read only");
// One failed optional read must not end the transaction, so each statement has its own savepoint.
let turn = Promise.resolve();
const query = (text, params = []) => {
  const run = async () => {
    await db.query("savepoint s");
    try {
      const r = await db.query(text, params);
      await db.query("release savepoint s");
      return r.rows;
    } catch (e) {
      await db.query("rollback to savepoint s");
      throw e;
    }
  };
  return (turn = turn.then(run, run));
};
const sql = Object.assign((s, ...v) => query(s.reduce((a, x, i) => a + (i ? `$${i}` : "") + x, ""), v), { query });
const { buys6Check } = await import("../src/lib/buys6/check.server.ts");
const out = await buys6Check(sql).finally(() => db.query("rollback").catch(() => {}));
await db.end();
console.log(JSON.stringify(out, null, 1));
process.exit(out.ok ? 0 : 1);
