-- backlog (2026-12-14, from tabs3): the Scoreboard counts forward-record rows by the register id their detail carries.
-- Additive: an expression index on only the rows that carry one, so the count reads the index, not all of estimates.
create index if not exists estimates_register_id on estimates ((detail->>'registerId')) where detail ? 'registerId';
