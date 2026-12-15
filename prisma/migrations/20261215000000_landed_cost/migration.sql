-- Landed-cost bills: freight, duty, import VAT, C&F and bank charges for goods bought on a foreign bill.

-- CreateEnum
CREATE TYPE "LandedCostType" AS ENUM ('FREIGHT', 'INSURANCE', 'CUSTOMS_DUTY', 'REGULATORY_DUTY', 'SUPPLEMENTARY_DUTY', 'IMPORT_VAT', 'ADVANCE_TAX', 'ADVANCE_INCOME_TAX', 'CF_AGENT', 'PORT_CHARGES', 'BANK_CHARGES', 'OTHER');

-- AlterTable
ALTER TABLE "bill_lines" ADD COLUMN     "cost_type" "LandedCostType";

-- AlterTable
ALTER TABLE "bills" ADD COLUMN     "import_bill_id" TEXT;

-- CreateIndex
CREATE INDEX "bills_import_bill_id_idx" ON "bills"("import_bill_id");

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_import_bill_id_fkey" FOREIGN KEY ("import_bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;
