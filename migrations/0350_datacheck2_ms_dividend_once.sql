-- datacheck2 item 2 (2026-12-22, the standing check's dividends:ms-div-near-duplicate: 496 Marketstack payments stored
-- on two ex-days within 4 days with the same amount, BMW.XETRA 1.9 on 2021-05-13 and 05-14). Additive only: a view;
-- no stored row is changed or deleted.
--
-- marketstack_dividends_once  every Marketstack dividend row with `repeat_of`: the ex-day of the other copy of the same
--                             payment (same listing, same amount within 0.1%, ex-days at most 4 days apart) that is
--                             kept, or null for a row that is itself kept. Kept: the copy with more of its pay, record
--                             and declared days stored; on a tie the later ex-day (pipeline9's rule for Marketstack's own
--                             repeats, dividend-lists.ts THEIR_REPEAT_DAYS). A reader takes `where repeat_of is null`.
create or replace view marketstack_dividends_once as
  select d.*,
         (select o.ex_day from marketstack_dividends o
           where o.symbol = d.symbol and o.ex_day <> d.ex_day and abs(o.ex_day - d.ex_day) <= 4 and abs(o.amount / d.amount - 1) < 0.001
             and ((o.pay_day is not null)::int + (o.record_day is not null)::int + (o.declared_day is not null)::int, o.ex_day)
               > ((d.pay_day is not null)::int + (d.record_day is not null)::int + (d.declared_day is not null)::int, d.ex_day)
           order by (o.pay_day is not null)::int + (o.record_day is not null)::int + (o.declared_day is not null)::int desc, o.ex_day desc
           limit 1) as repeat_of
  from marketstack_dividends d;
revoke all on marketstack_dividends_once from public;
