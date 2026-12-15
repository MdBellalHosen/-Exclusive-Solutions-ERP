-- A ledger entry can be matched to one bank statement line at most.

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_matched_entry_id_key" ON "bank_statement_lines"("matched_entry_id");
