-- Go-live: comparisons with the old books, and the accounts team's sign-off.

-- CreateEnum
CREATE TYPE "BooksCheckKind" AS ENUM ('TRIAL_BALANCE', 'CUSTOMERS', 'SUPPLIERS');

-- CreateTable
CREATE TABLE "books_checks" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "kind" "BooksCheckKind" NOT NULL,
    "as_of" DATE NOT NULL,
    "opening_only" BOOLEAN NOT NULL DEFAULT false,
    "file_name" TEXT,
    "matched" INTEGER NOT NULL,
    "differences" INTEGER NOT NULL,
    "result" JSONB NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "books_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "go_live_signoffs" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "go_live_signoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "books_checks_company_id_created_at_idx" ON "books_checks"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "go_live_signoffs_company_id_user_id_key" ON "go_live_signoffs"("company_id", "user_id");

-- AddForeignKey
ALTER TABLE "books_checks" ADD CONSTRAINT "books_checks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_checks" ADD CONSTRAINT "books_checks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "go_live_signoffs" ADD CONSTRAINT "go_live_signoffs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "go_live_signoffs" ADD CONSTRAINT "go_live_signoffs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
