-- datacheck2 item 2 (2026-12-22, the standing check's dividends:ms-div-near-duplicate: 496 Marketstack payments stored
-- on two ex-days within 4 days with the same amount, AMGN 1.76 on 2021-02-11 and 02-12, JKHY 0.55 on 2024-05-24 and
-- 05-28). Additive only: a view; no stored row is changed or deleted.
--
-- marketstack_dividends_once  every Marketstack dividend row with `repeat_of`: the ex-day of the other copy of the same
--                             payment (same listing, same amount within 0.1%, ex-days at most 4 days apart) that is
--                             kept, or null for a row that is itself kept. Kept: the earlier ex-day. Most pairs are one
--                             session apart, the shape of a record day listed as a second ex-day (before 2024-05-28 the
--                             record day was the session after the ex-day), and an ex-day is never after its record
--                             day. A reader takes `where repeat_of is null`.
create or replace view marketstack_dividends_once as
  select d.*,
         (select min(o.ex_day) from marketstack_dividends o
           where o.symbol = d.symbol and o.ex_day < d.ex_day and d.ex_day - o.ex_day <= 4 and abs(o.amount / d.amount - 1) < 0.001) as repeat_of
  from marketstack_dividends d;
revoke all on marketstack_dividends_once from public;
