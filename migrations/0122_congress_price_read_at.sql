-- dataaudit6 G2 (dataaudit5 D6 left open): when each stored price was read. A trade's prices are read from Yahoo's
-- split-adjusted series, so each is on the share basis of the day it was read; the page divides it by the splits
-- since then. priced_at is the row's LAST pricing and moves when a later column (px_disclosed, after the disclosure's
-- next session) is filled, so a split between the two reads was missed for px_trade. Each column now keeps its own
-- read time, written once with the price; rows priced before this migration keep null and fall back to priced_at.
alter table congress_trades add column if not exists px_trade_at timestamptz;
alter table congress_trades add column if not exists px_disclosed_at timestamptz;
