-- Recurring monthly vouchers (PRD VCH-8).

-- CreateTable
CREATE TABLE "recurring_vouchers" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "VoucherType" NOT NULL,
    "narration" TEXT,
    "lines" JSONB NOT NULL,
    "day_of_month" INTEGER NOT NULL,
    "next_date" DATE NOT NULL,
    "end_date" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_voucher_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_vouchers_company_id_next_date_idx" ON "recurring_vouchers"("company_id", "next_date");

-- AddForeignKey
ALTER TABLE "recurring_vouchers" ADD CONSTRAINT "recurring_vouchers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_vouchers" ADD CONSTRAINT "recurring_vouchers_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
