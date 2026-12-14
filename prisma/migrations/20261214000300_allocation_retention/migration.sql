-- Retention collected against an invoice is kept apart from the receivable it settles.
-- AlterTable
ALTER TABLE "allocations" ADD COLUMN     "retention_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
