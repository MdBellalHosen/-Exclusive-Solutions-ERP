-- Debit notes on purchase bills: decreases (returns, price cuts) and increases, posted as DEBIT_NOTE vouchers.

-- AlterEnum
ALTER TYPE "VoucherType" ADD VALUE 'DEBIT_NOTE';

-- CreateEnum
CREATE TYPE "DebitNoteDirection" AS ENUM ('DECREASE', 'INCREASE');

-- CreateTable
CREATE TABLE "debit_notes" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "bill_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "direction" "DebitNoteDirection" NOT NULL,
    "reason" TEXT NOT NULL,
    "supplier_doc_no" TEXT,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "voucher_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "debit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debit_note_lines" (
    "id" TEXT NOT NULL,
    "debit_note_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "bill_line_id" TEXT NOT NULL,
    "quantity" DECIMAL(18,3),
    "amount" DECIMAL(18,2) NOT NULL,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "debit_note_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "debit_notes_voucher_id_key" ON "debit_notes"("voucher_id");

-- CreateIndex
CREATE INDEX "debit_notes_bill_id_idx" ON "debit_notes"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "debit_notes_company_id_number_key" ON "debit_notes"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "debit_note_lines_debit_note_id_line_no_key" ON "debit_note_lines"("debit_note_id", "line_no");

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_debit_note_id_fkey" FOREIGN KEY ("debit_note_id") REFERENCES "debit_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_bill_line_id_fkey" FOREIGN KEY ("bill_line_id") REFERENCES "bill_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
