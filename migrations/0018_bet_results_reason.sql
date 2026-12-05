-- Why a bet was written as void (audit C1, 2026-12-05). A void is written only when the exchange itself said the
-- market was voided or cancelled ('exchange-void'), or when the bet was still unsettled 120 days after its real
-- closing time ('ceiling'). Rows written before this column existed have no reason: they were voided by the old
-- fourteen-day rule, which could void a market that was simply missing from the exchange's reply.
alter table bet_results add column if not exists reason text;
