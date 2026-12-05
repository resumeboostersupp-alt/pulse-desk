-- Audit 2026-12 (markets L17): the entry-level collector checks whether a session's levels are already written with
-- `kind = 'exit' and slot like '<day>|%'`. The unique (kind, subject, slot) index cannot serve a prefix match unless the
-- database collation is C, so that check walked every exit row. Nothing is deleted and no retention changes.
create index if not exists estimates_kind_slot_prefix on estimates (kind, slot text_pattern_ops);
