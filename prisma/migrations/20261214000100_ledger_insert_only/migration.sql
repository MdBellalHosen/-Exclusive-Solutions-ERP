-- The ledger is insert-only (PRD: posted entries are never edited or deleted).
-- A mistake is corrected by posting a reversal voucher, so any UPDATE, DELETE
-- or TRUNCATE on ledger_entries is refused by the database itself.

CREATE OR REPLACE FUNCTION prevent_ledger_entry_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is insert-only: % is not allowed. Post a reversal voucher instead.', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_no_update_or_delete
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_entry_change();

CREATE TRIGGER ledger_entries_no_truncate
  BEFORE TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_ledger_entry_change();
