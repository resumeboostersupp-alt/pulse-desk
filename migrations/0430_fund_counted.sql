-- fund2b (2027-01-02; register 2027-01-02-fund2b-changes-read-right). Additive only: three empty columns, nothing existing changes.
-- holders and shares stay what the reader counted over every first report; the job's check that the packs give them back rests on
-- them. The new ones are what the pages show: only reports fit to be trusted, and a stock that went counted with the one that
-- follows it. Written by src/lib/funds/changes.server.ts.
-- counted_holders, counted_shares  the stock's holders and shares counted that way at this quarter's end
-- counted_before                   holders a quarter earlier, counted the same way; empty when no change can be told of the stock
-- About 16 bytes a line, 20,000 lines a quarter: 0.3 MB a quarter, 0.1 MB a month.
alter table fund_stock_quarters add column if not exists counted_holders integer;
alter table fund_stock_quarters add column if not exists counted_shares double precision;
alter table fund_stock_quarters add column if not exists counted_before integer;
