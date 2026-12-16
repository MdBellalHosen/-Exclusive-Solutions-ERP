-- Expense claims: employee logins, project manager approval, and receipt photos kept in the database.

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "data" BYTEA;

-- AlterTable
ALTER TABLE "expense_claims" ADD COLUMN     "manager_approved_at" TIMESTAMP(3),
ADD COLUMN     "manager_approved_by_id" TEXT,
ADD COLUMN     "rejection_reason" TEXT;

-- AlterTable
ALTER TABLE "parties" ADD COLUMN     "user_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "parties_user_id_key" ON "parties"("user_id");

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_manager_approved_by_id_fkey" FOREIGN KEY ("manager_approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
