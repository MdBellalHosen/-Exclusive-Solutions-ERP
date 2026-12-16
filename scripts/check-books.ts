/**
 * Runs the books health check against DATABASE_URL and exits non-zero if anything is wrong.
 * Used by the monthly restore test, and by hand: `npx tsx scripts/check-books.ts`.
 */
import { PrismaClient } from "@prisma/client";
import { checkBooks } from "../src/modules/ledger/integrity.ts";

const db = new PrismaClient();

async function main() {
  const companies = await db.company.findMany({ select: { id: true, name: true } });
  if (companies.length === 0) throw new Error("No company in this database.");
  let healthy = true;
  for (const company of companies) {
    const result = await checkBooks(db, company.id);
    console.log(`${company.name}: ${result.vouchers} posted vouchers, ${result.entries} entries, debits ${result.debit}, credits ${result.credit}.`);
    for (const problem of result.problems) console.log(`  PROBLEM: ${problem.message}`);
    healthy &&= result.healthy;
  }
  if (!healthy) process.exitCode = 1;
  else console.log("The books are in order.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
