# Exclusive Solutions ERP

Web-based ERP for **Exclusive Solutions Ltd.**, a solar EPC company in Dhaka, Bangladesh.

Phase 1 is the **Accounts module**: one double-entry ledger for cash, bank, bKash/Nagad, receivables and payables; profit and loss for every solar project; Mushak 6.3 VAT invoices; and one-click trial balance, profit & loss and balance sheet.

The full requirements are in [docs/PRD.md](docs/PRD.md).

**Live:** <https://exclusive-solutions-erp.vercel.app> (test copy on Vercel's free plan with a Neon database in Singapore; see [docs/DEPLOY.md](docs/DEPLOY.md)).

## Status

Phase 1 is in progress. The plan below comes from the PRD's delivery plan.

| Stage | Weeks | Status |
| --- | --- | --- |
| Setup, login, chart of accounts | 1 | Done |
| Vouchers, ledger, approvals | 2–3 | Done |
| Invoices, receipts, milestones | 4–5 | Done |
| Bills, payments, VDS, imports | 6–7 | Done |
| Banks, cheques, expenses | 8 | Done |
| Projects, tax books, reports | 9–10 | Done |
| Testing, opening balances | 11–12 | Done: opening balances, imports, go-live checklist and comparison with the old books; testing with the accounts team next |
| Go-live and parallel run | 13–16 | Ready to start: audit trail, nightly books check and backups, rate limits, recurring vouchers, attachments and reminders are in; go-live date and parallel run with the accounts team next |

Later phases: inventory and purchasing (Phase 2), sales and CRM (Phase 3), HR and payroll (Phase 4).

## Phase 1 features

- Chart of accounts with a default Bangladesh solar EPC chart
- Payment, receipt, journal and contra vouchers with approval and period lock
- Customers, Mushak 6.3 sales invoices, milestone billing, retention, receipts, aging
- Suppliers, purchase bills, import landed cost, VDS and TDS on payments
- Cash, bank and mobile wallets, cheque register, bank reconciliation
- Expense claims from a phone with receipt photos; petty cash and staff advances
- Project cost centres, budgets and project P&L
- VAT, VDS and AIT registers; Mushak 6.1 and 6.2 books; VAT return figures
- Reports exported to PDF and Excel, in BDT with lakh/crore formatting

## Tech stack

| Layer | Choice |
| --- | --- |
| App (UI + API) | Next.js (App Router), TypeScript |
| UI | Tailwind CSS, shadcn/ui, TanStack Table |
| Look | White pages in the logo's colours: navy `#003275` for actions and headings, leaf green `#2b9701` for posted and money in, sun `#feab02` for what needs attention (set in `src/app/globals.css`); IBM Plex Sans for text and figures, Montserrat for page titles |
| Database | PostgreSQL 16 |
| ORM | Prisma |
| Auth | Better Auth with roles and 2FA |
| Validation | Zod |
| PDF / Excel | The browser's print to PDF / a small built-in .xlsx writer (`src/lib/xlsx.ts`, no extra package) |
| Files / Email | Cloudflare R2 / Resend |
| Hosting | VPS with Docker Compose and Nginx |
| Monitoring | Sentry, Uptime Kuma |

## Getting started

You need Node.js 22 or newer, npm, Git and Docker Desktop.

The repository name starts with a hyphen, so clone it into a folder with a plain name:

```bash
git clone https://github.com/MdBellalHosen/-Exclusive-Solutions-ERP.git exclusive-solutions-erp
cd exclusive-solutions-erp

cp .env.example .env          # then edit the values
docker compose up -d db       # starts PostgreSQL on port 5432
npm install
npx prisma migrate dev        # creates the database tables
npm run db:seed               # adds the company, fiscal year and chart of accounts
npm run create-user -- --email you@example.com --name "Your Name" --role ADMIN
npm run dev
```

Open <http://localhost:3000> and sign in with the email and the temporary password that `create-user` printed. Admins and Accountants are asked to turn on two-factor authentication (an authenticator app such as Google Authenticator) before they can use the ERP. The health check is at <http://localhost:3000/api/health>.

### Demo data

To try the ERP out or show it, fill an empty database with about six months of a solar EPC company's books:

```bash
npm run db:seed
npm run seed:demo -- --confirm
```

- **What goes in:**
  - opening balances and unpaid invoices and bills at go-live;
  - eight customers, nine suppliers (one foreign) and five projects with milestones and budgets;
  - invoices and receipts, with VAT and income tax deducted, cheques (one bounced) and an advance;
  - an import with its customs and C&F bills;
  - local bills and payments (with VDS), a credit note and a debit note;
  - staff advances and expense claims;
  - salaries, rent, loan instalments and depreciation;
  - recurring rent and an O&M contract;
  - the first three months locked.
- **Left waiting on purpose:** a voucher to approve, drafts, claims, unpaid bills and a pending cheque, so the dashboard has something to show.
- **How it is entered:** through the same rules as the screens, so the books balance.
- **Demo users:** one per role (`admin@demo.test`, `accountant@demo.test`, `assistant@demo.test`, `pm@demo.test`, `engineer@demo.test`, `auditor@demo.test`), all with the password it prints at the end, or the one you give with `--password`.

Use a database kept for demos (on Neon, a separate branch): ledger entries cannot be deleted, so demo data cannot be taken out again. The script refuses to run on books that already have vouchers or parties.

## Using the accounts module

| Screen | Who | What it does |
| --- | --- | --- |
| Vouchers | Assistants draft; Accountants and Admins post; Auditors read | Payment, receipt, journal and contra vouchers: draft, submit, post, reverse, print; attach receipts and scans to any voucher; repeat a voucher every month (rent, depreciation), which makes a draft on its day, nightly or on demand, to check and post as usual |
| Chart of accounts | Everyone who works with the books; Admins change it | Account tree with balances; add, rename, deactivate |
| Audit trail and books health | Admins and Auditors | Every change with who, when and the values before and after; a check that the books balance, run on demand and nightly with an email to Admins if not |
| Go-live | Everyone who works with the books; Accountants and Admins sign off | A checklist worked out from the data (company details, users with two-step sign-in, banks, opening balances, 3900 at zero, VAT rate, earlier months locked, opening trial balance agreeing with the old books); compare the old trial balance, customer or supplier balances from a CSV, at go-live or any month end of the parallel run; the accounts team's sign-off |
| Import | Assistants and up import customers, suppliers and employees; Accountants and Admins import unpaid invoices and bills | From a spreadsheet saved as CSV, with a template for each; check the file first (nothing is saved), then import; rows already in the system are skipped, so a file can be imported again after fixing its problem rows |
| Opening balances | Accountants and Admins bring over documents; an Admin posts the account balances | The old books on the go-live date in four steps: customers' unpaid invoices and suppliers' unpaid bills one by one (with their own dates, so aging and payments work from day one; foreign bills keep their booked rate), advances by customer, supplier and employee, then every other account's balance. Each posts against 3900 Opening balances clearing, which ends at zero. Entries can be removed until something is settled against them |
| Periods | Admin locks and unlocks; others read | Month-end close; add the next fiscal year |
| Users & roles | Admin | Add people, roles, password resets, deactivation |
| Company details | Admin | Name, address, BIN and TIN printed on invoices |
| Customers | Assistants and up add and edit; Auditors read | Customer records with BIN, VAT and tax deduction flags; balances, open invoices, statement |
| Invoices | Assistants draft; Accountants and Admins post | Mushak 6.3 sales invoices with VAT, discount and retention; print; O&M, maintenance and consultancy contracts billed every month, 3 or 6 months or year from an invoice entered once, as drafts with the service period in the notes, at the VAT rate in effect on each date |
| Receipts | Accountants and Admins | Money received against invoices and retention, with VAT and income tax deducted at source; advances |
| Credit notes | Assistants draft; Accountants and Admins post | Mushak 6.7 credit notes for goods returned or prices reduced on a posted invoice; refunds of a customer's credit as draft payment vouchers |
| Suppliers | Assistants and up add and edit; Auditors read | Local and foreign suppliers with currency, BIN, TIN, bank details, and the VDS and TDS rates used when paying them |
| Bills | Assistants draft; Accountants and Admins post | Supplier bills for a project or general expense, with input VAT from the supplier's Mushak 6.3; foreign bills at their exchange rate; landed-cost bills for an import's freight, duty, import VAT, AT, AIT, C&F and bank charges, with landed cost per unit |
| Debit notes | Assistants draft; Accountants and Admins post | Changes to posted Taka bills: goods returned or prices cut (with the supplier's Mushak 6.7) and price rises (their Mushak 6.8) |
| Cash and bank | Everyone who works with the books; Admin adds accounts | Cash boxes, bank accounts and wallets with balances; day-by-day cash and bank books; a warning when cash would go below zero; bank and wallet charges split out to 6600 on receipts and payments |
| Bank reconciliation | Accountants and Admins | Import the bank statement as CSV, match lines to the books automatically or by hand, book bank charges and interest, complete and print the reconciliation statement |
| Expenses | Everyone submits their own; project managers approve for their projects, then Accountants; Admins above ৳50,000 | Quick entry on a phone with a receipt photo; approval posts the expense to the project and settles the employee's advance, or pays it from cash, bank or bKash |
| Employees | Assistants and up add staff and give or take back petty cash and advances; Auditors read | Who holds how much of the company's money (1230 Staff advances), who is owed for spending their own, and each person's advance account |
| VAT & tax | Everyone who works with the books | Mushak 9.1 figures for each month (supplies, purchases, adjustments and net payable VAT); sales book (Mushak 6.2) and purchase book (Mushak 6.1) from posted documents; VDS and income tax registers with what is left to deposit and claim; download as Excel (.xlsx, with real numbers and dates) or CSV, or print to PDF |
| Dashboard | Everyone; figures for those who work with the books | Needs attention: vouchers and expense claims waiting for approval, recurring vouchers and contract invoices due, cheques due this week, retention due for release, the VAT return before the 15th and months to lock. Cash, bank and wallet balances today; receivables and payables due in the next 7 days and overdue; this month's income against expenses; the five running projects with the lowest margin. Project managers see their own projects and expense claims |
| Accounts | Everyone who works with the books | One month at a time: revenue, direct costs, running expenses, net profit and the total balance, with twelve months of revenue against costs, the daily balance, where the money came from and went, and the month's entries |
| Inventory | Everyone who works with the books; Admins delete | Panels, inverters, batteries and the rest: stock in, stock out to a project, stock counts, low-stock warnings and value at the latest price. Units only: costs reach the books from the supplier's bill |
| Reports | Everyone who works with the books | Profit and loss (by project, against the period before), balance sheet, cash flow statement, trial balance, general ledger, day book and expenses by category; filters by date, project and party; download as Excel (.xlsx, with real numbers and dates) or CSV, or print to PDF |
| Cheque register | Everyone who works with the books; Accountants clear and bounce | Cheques issued and received, from receipts, payments or by hand; post-dated cheques due this week; a bounced cheque can reverse its receipt |
| Payables aging | Everyone who works with the books | What we owe each supplier by age of bill on any date; advances and LC margin held; supplier statements |
| Supplier payments | Assistants and up record; the approval limit applies | Pay bills with VDS and TDS withheld and a Mushak 6.6 certificate; advances and LC margin, set off later; exchange gain or loss on foreign bills |
| Tax rates | Admin changes; others read | VAT, VDS and TDS rates with the dates they apply; a new rate ends the old one |
| Projects | Assistants and up set up; Project managers see their own | Contract value, retention and defect liability; milestones that each raise a draft invoice; billed against contract |
| Project profit and budget | Assistants and up set budgets; Project managers see their own | Budget by cost head against actual cost; revenue, cost, gross margin and cash in against cash out; running projects by lowest margin or most overdue; a closed project takes no more income or costs, but its customer can still pay (retention included) and its suppliers can still be paid |
| Aging & retention | Everyone who works with the books | What each customer owes, in 0–30, 31–60, 61–90 and 90+ day buckets, on any date; retention held and when it falls due |

For field staff to submit expenses, an Admin gives them a login (Project manager role) and the accountant links that login to their name on the Employees page. On a phone, the **+ Expense** button at the top opens the form. Receipt photos (JPG, PNG, WebP, HEIC or PDF, up to 3 MB) are kept in the database for now and shown only to the submitter, the project's manager and the accounts team.

Project costs count against the budget head of their account: equipment (5100, 5200), mounting structure (5150), cabling (5160), labour (5300, 5400), transport (5500) and other (5600 and the rest). An Admin can change an account's head on the Chart of accounts page.

Moving from the old books: see [docs/GO-LIVE.md](docs/GO-LIVE.md) for the go-live steps, the testing checklist and the parallel run.

Keeping it safe once live: see [docs/OPERATIONS.md](docs/OPERATIONS.md) for the nightly books check, backups and restore tests, the audit trail and sign-in protection.

The **EN / বাংলা** button changes the menu, sign-in, Dashboard, Accounts, Inventory and Projects list. The other pages are in English for now; add their texts to `src/lib/i18n.ts`.

The photos in `public/photos` are from [Pexels](https://www.pexels.com/license/) (free to use). They show the kind of project, not the company's own sites; put your own photos in under the same file names to replace them.

## Users and login

- There is no public sign-up. Create the first Admin with `npm run create-user`. After that, Admins add people, change roles, reset passwords and deactivate people under **Settings → Users & roles**. The roles are `ADMIN`, `ACCOUNTANT`, `ACCOUNTS_ASSISTANT`, `PROJECT_MANAGER` and `AUDITOR`.
- People change their own password under **Security**.
- To set the password yourself instead of getting a generated one, put it in the `NEW_USER_PASSWORD` environment variable.
- Sessions end after 30 minutes without activity. In production, sign-in is limited to 5 attempts a minute from one address.
- What each role may do is defined in `src/lib/permissions.ts`.
- Admins have full control without breaking the books. **Edit (Admin)** on a posted voucher, invoice or Taka bill corrects it in one step (a reversal, a full credit note or a full debit note) and opens a draft copy to change and post again; the original and its correction stay in the books. Admins can **delete** a customer, supplier or account that was never used (used ones are deactivated), and may approve their own payment vouchers above the approval limit. See `src/modules/admin/full-control.ts`.
- **Delete (Admin)** removes any voucher, invoice, bill, credit or debit note, expense, project, cheque or recurring template completely, posted or not, with everything that hangs off it (ledger lines, monthly totals, notes, payment matches), so the books still balance. The ledger stays insert-only for everything else: only `src/modules/admin/purge.ts` may delete entries, for its own transaction. **Settings → Clear all entries** empties every transaction for a fresh start (type CLEAR), keeping the company, chart of accounts, tax rates and users. Both are written to the audit trail. Removing posted records can make VAT returns already filed stop matching the books.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm start` | Run the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check without building |
| `npm test` | Unit tests (Node's built-in test runner) |
| `npm run test:db` | Database tests for posting, periods and reversals. Needs `TEST_DATABASE_URL` pointing at a separate, throwaway database with migrations applied |
| `npm run db:migrate` | Create and apply a database migration |
| `npm run db:seed` | Load the default data |
| `npm run db:studio` | Open Prisma Studio to browse the data |
| `npm run create-user` | Create a user or reset a password, with a role |
| `npm run seed:demo -- --confirm` | Fill empty books with six months of demo data and demo users (demo databases only) |

## Project structure

```text
src/
  app/          Next.js routes (App Router)
  components/   Shared UI components
  lib/          Shared helpers: database client, money, fiscal year
  modules/      ledger, parties, projects, sales, purchases, banking, tax, reports
prisma/         Schema, migrations and seed data
docs/           PRD and design notes
```

## Accounting rules for contributors

These rules keep the books correct. Every pull request must follow them.

1. Only the ledger module's `postVoucher()` writes ledger entries. Other modules call it.
2. Ledger entries are insert-only. A mistake is corrected with a reversal voucher, never an edit or delete. A database trigger refuses any UPDATE, DELETE or TRUNCATE on `ledger_entries`.
3. A voucher posts only when total debit equals total credit.
4. Money is stored as `NUMERIC(18,2)` and calculated with the helpers in `src/lib`, never with JavaScript floating-point numbers.
5. Tax rates come from the `tax_rates` table with effective dates. No rate is written into code.
6. Every posting rule has an automated test.

## Workflow

- Every change is made on its own branch and merged into `main` through a pull request.
- Branch names: `feat/...` for features, `fix/...` for bug fixes, `chore/...` for setup and tooling, `docs/...` for documentation.
- When one pull request depends on another, its description says so. Merge them in the order given.
- GitHub Actions runs lint, type check, tests, Prisma validation and a production build on every pull request.

## Database changes

1. Edit `prisma/schema.prisma`.
2. Run `npx prisma migrate dev --name short-description` to create a migration in `prisma/migrations/`.
3. Commit the schema and the new migration folder together.

CI fails when the schema changed without a migration and prints the SQL that is missing. Never edit a migration that is already on `main`; add a new one.

## Deployment

| Copy | Where | Status |
| --- | --- | --- |
| Test and demo | Vercel (Hobby) + Neon, step by step in [docs/DEPLOY.md](docs/DEPLOY.md) | Ready to set up |
| Production | Company VPS with Docker Compose and Nginx at a subdomain such as `erp.exclusivesolutionsltd.com`; encrypted nightly backups to Cloudflare R2 and a monthly restore test ([docs/OPERATIONS.md](docs/OPERATIONS.md)) | Planned for go-live |

Vercel's free Hobby plan is for non-commercial use only, so real company books go on the VPS or a paid Vercel plan.
