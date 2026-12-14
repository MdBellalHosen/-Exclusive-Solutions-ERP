-- Supplier payments: foreign amounts settled on foreign bills, and Mushak 6.6 VDS certificates.

-- AlterTable
ALTER TABLE "allocations" ADD COLUMN     "foreign_amount" DECIMAL(18,2);

-- CreateTable
CREATE TABLE "vds_certificates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "fiscal_year_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "voucher_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vds_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vds_certificates_voucher_id_key" ON "vds_certificates"("voucher_id");

-- CreateIndex
CREATE INDEX "vds_certificates_supplier_id_idx" ON "vds_certificates"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "vds_certificates_company_id_number_key" ON "vds_certificates"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "vds_certificates_company_id_fiscal_year_id_sequence_key" ON "vds_certificates"("company_id", "fiscal_year_id", "sequence");

-- AddForeignKey
ALTER TABLE "vds_certificates" ADD CONSTRAINT "vds_certificates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vds_certificates" ADD CONSTRAINT "vds_certificates_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vds_certificates" ADD CONSTRAINT "vds_certificates_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vds_certificates" ADD CONSTRAINT "vds_certificates_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
