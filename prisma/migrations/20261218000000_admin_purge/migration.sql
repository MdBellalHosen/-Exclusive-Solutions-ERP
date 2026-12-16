-- Admins can remove a posted record completely, or clear all entries (src/modules/admin/purge.ts).
-- The ledger stays insert-only for everything else: only a transaction that has run
-- SELECT set_config('app.ledger_purge', 'on', true) may delete ledger entries, and the
-- setting ends with that transaction.

CREATE OR REPLACE FUNCTION prevent_ledger_entry_change() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.ledger_purge', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ledger_entries is insert-only: % is not allowed. Post a reversal voucher instead.', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
