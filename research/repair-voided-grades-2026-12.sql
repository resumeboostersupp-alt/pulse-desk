-- One-off repair for audit findings C1, C2 and C3 (research/audit-bets-sports-weather-2026-12.md), 2026-12-05.
-- NOT RUN. NOT A MIGRATION: this file sits outside migrations/ on purpose so nothing applies it automatically.
-- The owner runs it by hand, step by step, only AFTER:
--   (a) migration 0018_bet_results_reason.sql has been applied (step 2 reads bet_results.reason), and
--   (b) the part-2 grader changes are deployed (bets.server.ts gradeBets reads verdicts with readKalshiMarkets /
--       readPolymarketMarkets and passes the Map to gradeRows; ledger.server.ts gradeCrowd uses crowdSettlement).
-- Re-opening rows before (b) would let the old fourteen-day rule void them again.
--
-- Re-opening changes the published track records: rows that were void (left out of every count) go back to
-- "waiting to grade", and later come back graded yes/no, voided by the exchange, or voided by the 120-day ceiling.
-- Run step 1 first and keep its numbers as the "before" counts.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Look first: how many rows each rule could have voided wrongly.

-- 1a. Exchange-tab bets (bet_results). Every void written before 0018 has no reason: it came from the old rule
--     "closed over 14 days ago and in a batch that was answered", which also voided markets simply missing from the
--     reply (C1) and bets due at a stale or question-level close (C2). Those still listed as open are certainly wrong.
select r.venue,
       count(*) as old_rule_voids,
       count(*) filter (where b.id is not null) as still_listed_open,
       count(*) filter (where c.last_close > now() - interval '120 days') as inside_120_day_ceiling,
       count(*) filter (where c.last_close is null) as no_close_known
from bet_results r
left join bets b on b.venue = r.venue and b.id = r.id and (b.closes_at is null or b.closes_at > now())
left join (
  select venue, id, max(closes_at) as last_close
  from (select venue, id, closes_at from bet_marks union all select venue, id, closes_at from outside_marks) x
  group by venue, id
) c on c.venue = r.venue and c.id = r.id
where r.yes is null and r.reason is null
group by r.venue;

-- 1b. Events-ledger crowd rows (Weather, Economy, Politics, Props, board cards). The old gradeCrowd settled every row
--     more than 14 days past due with hit = null and outcome {"unsettled": true} whenever Kalshi gave no yes/no,
--     including when the request failed or was refused (C3). By group:
select detail->>'group' as grp, count(*) as old_rule_voids,
       count(*) filter (where outcome->>'result' is null) as no_answer_at_all
from estimates
where kind = 'crowd' and graded_at is not null and hit is null and outcome->>'unsettled' = 'true'
group by 1 order by 2 desc;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Keep copies (nothing is lost if the repair is undone).
create table if not exists repair_20261205_bet_results as
  select r.*, now() as copied_at from bet_results r where r.yes is null and r.reason is null;
create table if not exists repair_20261205_crowd as
  select e.id, e.graded_at, e.hit, e.outcome, now() as copied_at from estimates e
  where e.kind = 'crowd' and e.graded_at is not null and e.hit is null and e.outcome->>'unsettled' = 'true';

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Re-open. The fixed graders then ask again. A bet past the 120-day ceiling with no settlement is voided again,
--    this time with reason 'ceiling'; a market the exchange itself voided is voided with reason 'exchange-void'.
begin;
delete from bet_results r using repair_20261205_bet_results k
  where r.venue = k.venue and r.id = k.id and r.yes is null and r.reason is null;
update estimates e set graded_at = null, hit = null, outcome = null
  from repair_20261205_crowd k
  where e.id = k.id and e.hit is null and e.outcome->>'unsettled' = 'true';
commit;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Undo, if needed (puts every copied row back exactly as it was).
-- begin;
-- insert into bet_results (venue, id, yes, checked_at) select venue, id, yes, checked_at from repair_20261205_bet_results
--   on conflict (venue, id) do nothing;
-- update estimates e set graded_at = k.graded_at, hit = k.hit, outcome = k.outcome from repair_20261205_crowd k
--   where e.id = k.id and e.graded_at is null;
-- commit;
