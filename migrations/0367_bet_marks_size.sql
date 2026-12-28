-- algo16 (2026-12-28): the number of contracts on offer beside each daily mark. Additive only: two empty columns, named
-- and typed as the bets table names them (0022).
--
-- Why: whether one kind of contract is priced wrong can only be asked at a price someone could really have bought at,
-- and the daily record kept the asking price without the number on offer (research/algo15/audit.md). A size cannot be
-- read again afterwards.
--
-- No default: empty means "not stored". Marks written before this migration stay empty and are never filled in;
-- Polymarket's listing gives no size, so its marks stay empty too. Written by markBets (bets.server.ts) from the same
-- stored row as the mark's own bid and ask, with no request of its own.
alter table bet_marks add column if not exists bid_size double precision;
alter table bet_marks add column if not exists ask_size double precision;
