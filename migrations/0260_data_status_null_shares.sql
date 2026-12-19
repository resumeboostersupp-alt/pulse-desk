-- dataaudit11 G2 (2026-12-19). Additive only: one nullable column on the data-status store.
--
-- data_status.null_shares   { n, window, shares: { <column>: share } }: of the dataset's recent rows (the registry's
--                           `nulls` probe, src/lib/data-status/registry.ts), the share with an empty value in each named
--                           column, as this check found it. The next checks compare against the median of the last
--                           week's (judgeNulls): a jump of 20 points is an amber finding on the Data status row.
alter table data_status add column if not exists null_shares jsonb;
