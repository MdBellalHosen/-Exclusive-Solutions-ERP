-- Database test: ledger_entries must refuse UPDATE, DELETE and TRUNCATE.
-- Run after migrations and the seed:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/tests/ledger-insert-only.sql
-- Everything runs inside a transaction that is rolled back, so no test data is kept.

BEGIN;

INSERT INTO users (id, name, email, updated_at)
VALUES ('test_user', 'Ledger Test', 'ledger-test@example.com', now());

INSERT INTO vouchers (id, company_id, fiscal_year_id, type, date, created_by_id, updated_at)
SELECT 'test_voucher', fy.company_id, fy.id, 'JOURNAL', CURRENT_DATE, 'test_user', now()
FROM fiscal_years fy
LIMIT 1;

INSERT INTO ledger_entries (id, company_id, voucher_id, date, account_id, debit)
SELECT 'test_entry', v.company_id, v.id, CURRENT_DATE, a.id, 100
FROM vouchers v
JOIN accounts a ON a.company_id = v.company_id AND a.code = '1110'
WHERE v.id = 'test_voucher';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ledger_entries WHERE id = 'test_entry') THEN
    RAISE EXCEPTION 'test setup failed: run the seed first';
  END IF;
END $$;

DO $$
BEGIN
  UPDATE ledger_entries SET debit = 999 WHERE id = 'test_entry';
  RAISE EXCEPTION 'UPDATE on ledger_entries was not blocked';
EXCEPTION WHEN restrict_violation THEN
  RAISE NOTICE 'ok: UPDATE blocked';
END $$;

DO $$
BEGIN
  DELETE FROM ledger_entries WHERE id = 'test_entry';
  RAISE EXCEPTION 'DELETE on ledger_entries was not blocked';
EXCEPTION WHEN restrict_violation THEN
  RAISE NOTICE 'ok: DELETE blocked';
END $$;

DO $$
BEGIN
  -- CASCADE so the foreign key from bank_statement_lines does not stop it first.
  TRUNCATE ledger_entries CASCADE;
  RAISE EXCEPTION 'TRUNCATE on ledger_entries was not blocked';
EXCEPTION WHEN restrict_violation THEN
  RAISE NOTICE 'ok: TRUNCATE blocked';
END $$;

ROLLBACK;
