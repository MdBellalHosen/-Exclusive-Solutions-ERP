-- Unpaid invoices and bills brought forward from the old books at go-live.

-- AlterTable
ALTER TABLE "bills" ADD COLUMN     "is_opening" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "is_opening" BOOLEAN NOT NULL DEFAULT false;
