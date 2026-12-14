# Exclusive Solutions ERP — Accounts Module PRD

Version 1 · 9 December 2026

## Overview

Exclusive Solutions ERP is a private web app where the accounts team records every taka in and out, ties it to a customer, supplier or solar project, and gets VAT-ready invoices and financial statements without Excel or manual ledgers. Phase 1 builds the **Accounts module** only; inventory, purchasing, sales and HR plug into the same ledger later.

The app runs on a subdomain of the company website (proposed: `erp.exclusivesolutionsltd.com`) and is used by about 5–8 staff: the MD, the accounts team, project managers and an external auditor.

**Phase 1 goals**

1. One double-entry ledger for cash, bank, bKash/Nagad, receivables and payables.
2. Profit or loss for every solar project, visible while the project is still running.
3. Mushak 6.3 VAT invoices issued from the ERP, with VAT and income tax deducted at source tracked on both sides.
4. Trial balance, profit & loss and balance sheet in one click, with month-end close in 2 working days or less.

**Success measures (proposed)**

| Measure | Target |
| --- | --- |
| Month-end close time | ≤ 2 working days |
| Receivables by customer and age | Live, no spreadsheet |
| Projects with a live P&L | 100% of projects opened after go-live |
| Spreadsheets used for accounts | None from the 2nd month after go-live |

## Business context

[Exclusive Solutions Ltd.](https://www.exclusivesolutionsltd.com/) is a Dhaka solar EPC company (founded 2022, about 20 staff) whose money moves in four patterns; the Accounts module must handle all of them from day one.

| Revenue stream | Example from the website | How cash comes in | What accounts must track |
| --- | --- | --- | --- |
| EPC projects: rooftop, on-grid, hybrid, off-grid, BIPV, BESS, utility-scale, EV charging, construction | 1.2 MW rooftop in Chattogram; 100 kW hybrid with 125 kWh BESS in Bogura | Milestones: advance, on delivery, on commissioning, retention | Project cost centre, milestone invoices, retention receivable, tax deducted by the buyer |
| Hybrid packages, 3–20 kW | 10 kW system estimated at ৳6,20,000 | Advance, balance at installation | Invoice per package, installation cost per job |
| Product sales (online shop) | Deye 5 kW hybrid inverter ৳1,18,000; TW Solar 585 W panel ৳17,400 | Full payment, or credit to dealers | Sales invoice and receipt; stock comes in Phase 2 |
| O&M and consultancy | Maintenance contracts, licence and trade support | Monthly or yearly fees | Recurring invoices |

**Money out.** Imported panels, inverters and batteries (LONGi, Jinko, JA Solar, Trina, TW Solar, Deye, Growatt, Solis, LVTOPSUN) paid by LC or TT in foreign currency, plus freight, customs and C&F charges. Locally: mounting structures, cables, site labour, subcontractors, transport to site, salaries, office rent and utilities.

**Customers.** Residential, commercial (offices, clinics, schools), industrial (factories, Mongla Port) and government or utility buyers (CREC, BPDB, DESCO, NESCO, city corporations). Government bodies and limited companies withhold VAT at source when they pay ([PwC](https://taxsummaries.pwc.com/bangladesh/corporate/other-taxes)), so the cash received is often less than the invoice. Receivables must record the gap as tax deducted, not as an unpaid balance.

**Website link.** The site already has customer login and a quotation request page. The ERP does not depend on it in Phase 1; accepted quotations can flow into the ERP in the Sales phase.

## Scope

Phase 1 delivers the Accounts module plus only the master data it needs (customers, suppliers, projects); every later module posts into the same ledger instead of keeping its own books.

**In scope for Phase 1**

- Chart of accounts, vouchers and general ledger
- Customers, suppliers and projects as master data
- Sales invoices (including milestone billing), receipts, credit notes
- Purchase bills, supplier payments, import landed cost
- Cash, bank and mobile wallets, cheque register, bank reconciliation
- Expenses and staff petty cash, with receipt uploads
- VAT (Mushak 6.3, 6.1, 6.2, 6.6), VAT deducted at source (VDS), income tax deducted at source (AIT/TDS)
- Financial and management reports with PDF and Excel export
- Users, roles, approvals, audit log

**Later modules**

| Module | Phase | Until then |
| --- | --- | --- |
| Inventory and warehouse (serial numbers, warranty tracking) | 2 | Equipment is expensed to the project on purchase |
| Purchase orders and LC workflow | 2 | LC costs entered as bills and vouchers |
| Sales and CRM (leads, quotations, website quotation sync) | 3 | Quotations stay on the website |
| HR and payroll | 4 | Salaries posted as payment vouchers |

**Not planned:** direct upload to the NBR VAT Online portal (the ERP exports the figures for the return instead) and a customer self-service portal. Every table carries a `company_id`, so other companies can be added later without a rebuild.

## Roles and permissions

Five roles cover the team; permissions are checked on the server for every action, not only hidden in the UI.

| Role | Typical user | Can | Cannot |
| --- | --- | --- | --- |
| Admin | MD / owner | Everything; approve vouchers above the limit; lock and unlock periods; manage users | — |
| Accountant | Accounts officer | Create and post vouchers, invoices, bills; reconcile banks; run all reports | Lock periods, manage users, edit posted entries |
| Accounts assistant | Data-entry staff | Draft vouchers, invoices and bills; upload receipts | Post or approve anything |
| Project manager | Site or project engineer | Submit expense claims for own projects; view own project P&L | See bank balances, other projects or company-wide reports |
| Auditor | External auditor | Read every ledger and report; export | Create or change anything |

**Approval rule.** Payment vouchers above ৳50,000 (configurable) need Admin approval before they post. The person who creates a voucher cannot approve it.

## Accounts module requirements

Every feature below creates or reads entries in one double-entry ledger; nothing keeps a separate balance. IDs such as COA-1 are for tracking each requirement as a build task.

### Chart of accounts

1. COA-1 Five root types: Asset, Liability, Equity, Income, Expense, with unlimited sub-groups in a tree.
2. COA-2 A default chart for a Bangladesh solar EPC is seeded at setup (table below). Admin can add, rename or deactivate accounts; an account with postings can never be deleted.
3. COA-3 Each account has a code (e.g. 1110) and flags: cash, bank, mobile wallet, receivable, payable, tax.
4. COA-4 Opening balances screen for the go-live date; it refuses to save unless debits equal credits.

| Code | Group | Example accounts |
| --- | --- | --- |
| 1000 | Current assets | Cash in hand; each bank account; bKash, Nagad; accounts receivable; retention receivable; advances to suppliers; LC margin; input VAT; VDS and AIT deducted by customers |
| 1500 | Fixed assets | Vehicles; tools and testing equipment; office equipment; accumulated depreciation |
| 2000 | Current liabilities | Accounts payable; customer advances; output VAT; VDS payable; TDS payable; salaries payable |
| 2500 | Long-term liabilities | Bank loans |
| 3000 | Equity | Share capital; retained earnings; directors' current account |
| 4000 | Income | EPC project revenue; package sales; product sales; O&M income; consultancy income; other income |
| 5000 | Direct costs | Equipment; import costs (freight, duty, C&F); installation labour; subcontractors; transport to site; site expenses |
| 6000 | Operating expenses | Salaries; office rent; utilities; marketing; travel; bank and wallet charges; depreciation |

### Vouchers and journal

1. VCH-1 Voucher types used in Bangladesh: Payment (PV), Receipt (RV), Journal (JV) and Contra (CV, cash-to-bank and bank-to-bank). Invoices and bills create their own system vouchers.
2. VCH-2 Automatic numbering per type per fiscal year, e.g. `PV-2627-00001` for fiscal year 2026–27.
3. VCH-3 Save is blocked unless total debit equals total credit.
4. VCH-4 Every line can carry a project, a party (customer, supplier or employee) and a narration.
5. VCH-5 Status flow: Draft → Submitted → Posted. A posted voucher is read-only; a correction is a reversal voucher linked to the original.
6. VCH-6 Any voucher can hold attachments (receipt photo, PDF).
7. VCH-7 Voucher PDF with the amount in words in Taka (lakh and crore) and Prepared / Checked / Approved signature lines.
8. VCH-8 Recurring templates for monthly entries such as rent and depreciation.

### Customers and receivables

1. AR-1 Customer record: name, type (residential, commercial, industrial, government), BIN, TIN, address, contact person, credit limit, and whether the customer withholds VAT and income tax.
2. AR-2 Sales invoice with lines (description, quantity, unit price, discount, VAT rate) printed as a Mushak 6.3 tax invoice showing both parties' names, addresses and BINs.
3. AR-3 Milestone billing: a project's contract value is split into milestones (for example 30% advance, 50% on delivery, 15% on commissioning, 5% retention). Each milestone raises its own invoice, and the project shows billed against contract value.
4. AR-4 Customer advances are held as a liability and set off against later invoices.
5. AR-5 One receipt can settle several invoices. The accountant records VDS and AIT withheld by the customer with the certificate number; those amounts post to claimable tax accounts, not to bad debt.
6. AR-6 Retention money is a separate receivable with a release date (end of the defect liability period) and a reminder.
7. AR-7 Credit notes (Mushak 6.7) and refunds.
8. AR-8 Customer statement PDF and an aging report in 0–30, 31–60, 61–90 and 90+ day buckets.

### Suppliers and payables

1. AP-1 Supplier record: local or foreign, currency, BIN, TIN, bank details, VDS and TDS category.
2. AP-2 Purchase bill linked to a project or to general expense; input VAT captured from the supplier's Mushak 6.3.
3. AP-3 When paying a supplier, the ERP calculates VDS from the supplier's category, records it as payable to the treasury and prints the Mushak 6.6 VDS certificate.
4. AP-4 Income tax deducted at source (TDS) on supplier and contractor payments, rate set per supplier category.
5. AP-5 Import purchases in USD or CNY: store the foreign amount and the exchange rate. A landed-cost bill adds freight, insurance, customs duty, import VAT, advance income tax, C&F agent and bank charges to the equipment cost. Exchange gain or loss posts automatically on payment.
6. AP-6 Supplier advances (LC margin, TT advance) are set off against the final bill.
7. AP-7 Debit notes (Mushak 6.8), payables aging and supplier statements.

### Cash, bank and mobile wallets

1. BNK-1 Any number of cash boxes, bank accounts and mobile wallets (bKash, Nagad, Rocket), each its own ledger account with its own book.
2. BNK-2 Cheque register for issued and received cheques: number, bank, date, status (pending, cleared, bounced). Post-dated cheques appear in a due list.
3. BNK-3 Bank reconciliation: import the bank statement (CSV or Excel), auto-match on amount, date and reference, confirm manual matches, print the reconciliation statement.
4. BNK-4 Daily cash book and bank book; a warning when a cash account would go negative.
5. BNK-5 Wallet and bank charges split out to an expense account automatically.

### Project accounting

1. PRJ-1 Project record: code, customer, type (rooftop, on-grid, hybrid, off-grid, BESS, EV charging, construction), capacity in kW and kWh, district, contract value, start and commissioning dates, status.
2. PRJ-2 Every income and cost line can be tagged to a project. Project managers submit expenses against their own projects.
3. PRJ-3 Budget per project by cost head (equipment, structure, cabling, labour, transport, other), with a budget-versus-actual report.
4. PRJ-4 Project P&L: revenue billed, cost to date, gross margin %, and cash received against cash spent.
5. PRJ-5 A running-projects view sorted by margin or by overdue receivable.
6. PRJ-6 Closing a project blocks new postings after the final invoice; retention stays open until it is collected.

### Expenses and petty cash

1. EXP-1 Quick expense entry that works on a phone: amount, category, project, paid from (cash, bank, wallet) and a receipt photo.
2. EXP-2 Petty cash and advances per employee, settled against their expense claims.
3. EXP-3 Claim approval: project manager, then accountant, then Admin above the limit.

### VAT and tax

1. TAX-1 A tax-rate table with effective-from and effective-to dates (standard 15%, reduced, zero, exempt). No rate is written into code: solar import rules alone changed in June 2026 and again in September 2026 with a 180-day concession ([Financial Express](https://thefinancialexpress.com.bd/trade/nbr-cuts-solar-equipment-import-tax-to-1pc)).
2. TAX-2 Output VAT from sales invoices; input VAT from purchase bills and import documents.
3. TAX-3 Mushak 6.3 numbering is sequential and unbroken, and every mandatory field (both BINs, names, addresses, VAT per line, total) is on the PDF.
4. TAX-4 VDS on both sides: withheld from suppliers (payable, Mushak 6.6 issued) and withheld by customers (claimable, certificate number stored). Limited companies such as Exclusive Solutions Ltd. are VDS withholding entities ([PwC](https://taxsummaries.pwc.com/bangladesh/corporate/other-taxes)).
5. TAX-5 Income tax deducted at source: by customers on contract receipts, and by the company on supplier and contractor payments.
6. TAX-6 Purchase book (Mushak 6.1) and sales book (Mushak 6.2) generated from posted documents.
7. TAX-7 VAT return summary (Mushak 9.1 figures) for each return period, exported for filing on the NBR portal.

### Reports and dashboard

Every report filters by date range, project and party, compares with the previous period, and exports to PDF and Excel.

| Report | Answers |
| --- | --- |
| Trial balance | Do the books balance, and what is each account's balance? |
| Profit & loss | Did we make money this month or year, overall and by project? |
| Balance sheet | What do we own and owe on a date? |
| Cash flow statement | Where did cash come from and go? |
| General ledger / account ledger | Every entry behind a balance |
| Day book, cash book, bank book | What moved today, by account |
| Receivables and payables aging | Who owes us, whom we owe, and for how long |
| Customer and supplier statements | A party's full history to send them |
| Project P&L and budget vs actual | Which projects are on budget and profitable |
| VAT, VDS and AIT registers | What to deposit, claim and file |
| Expenses by category | Where operating money goes |

The home dashboard shows today's cash, bank and wallet balances; receivables and payables due in the next 7 days; this month's income against expenses; and the five running projects with the lowest margin.

## Posting rules for a solar project

One project, from advance to retention release, produces the ten entries below; each becomes a coded and tested posting rule, so staff fill in forms and never write debits and credits by hand.

| Step | Document | Debit | Credit |
| --- | --- | --- | --- |
| 1. Contract signed | Project and milestones set up | No posting | No posting |
| 2. Advance received | Receipt voucher | Bank | Customer advance |
| 3. Equipment bought locally | Purchase bill with supplier's Mushak 6.3 | Equipment cost (project); input VAT | Supplier payable |
| 4. Equipment imported | Landed-cost bill | Equipment cost (project) including freight, duty, C\&F; input VAT on import | Foreign supplier payable at bill-date rate; C&F agent payable |
| 5. Supplier paid | Payment voucher | Supplier payable | Bank; VDS payable; TDS payable; exchange gain or loss for any rate difference |
| 6. Site costs | Payment voucher or expense claim | Labour, transport, site expenses (project) | Cash, bank or wallet |
| 7. Milestone invoiced | Sales invoice as Mushak 6.3 | Customer receivable; retention receivable for the retained share | Project revenue; output VAT |
| 8. Advance set off | System journal | Customer advance | Customer receivable |
| 9. Customer pays, net of tax withheld | Receipt voucher | Bank; VDS claimable; AIT claimable | Customer receivable |
| 10. Retention released | Receipt voucher | Bank | Retention receivable |

Whether output VAT falls due when an advance is received, rather than at invoicing, is a point for the company's VAT consultant; the rule is a setting, not code.

## Data model

One table, `ledger_entries`, is the single source of truth: every balance and report is computed from it, and only one service function is allowed to write to it.

| Table | Key fields | Notes |
| --- | --- | --- |
| `companies` | name, BIN, TIN, address, fiscal year start (1 July) | Every other table carries `company_id` |
| `fiscal_periods` | start, end, status (open, locked) | A locked month accepts no postings |
| `accounts` | code, name, type, parent\_id, flags, currency, active | Chart of accounts tree |
| `parties` | kind (customer, supplier, employee), name, type, BIN, TIN, VDS category, TDS category, credit limit | One table for every counterparty |
| `projects` | code, customer\_id, type, capacity\_kw, capacity\_kwh, district, contract\_value, status | Cost centre |
| `project_milestones` | project\_id, name, percent, amount, trigger, invoice\_id | Drives milestone billing |
| `project_budgets` | project\_id, cost\_head, amount | Budget vs actual |
| `vouchers` | type, number, date, status, narration, created\_by, approved\_by, reversal\_of | Header for every posting |
| `ledger_entries` | voucher\_id, account\_id, debit, credit, party\_id, project\_id, currency, fx\_rate, amount\_bdt | Insert-only |
| `invoices`, `invoice_lines` | number, Mushak number, customer, due date; lines with qty, price, discount, vat\_rate\_id | Posting creates a voucher |
| `bills`, `bill_lines` | supplier, supplier invoice no, landed-cost lines | Posting creates a voucher |
| `allocations` | receipt or payment voucher ↔ invoice or bill, amount, VDS, AIT, certificate no | Settles receivables and payables |
| `cheques` | number, bank, date, amount, direction, status | Cheque register |
| `bank_statement_lines`, `reconciliations` | imported line, matched entry, statement date | Bank reconciliation |
| `tax_rates` | code, kind (VAT, VDS, TDS), rate, effective\_from, effective\_to | Never hard-coded |
| `attachments` | owner type, owner id, storage key, uploaded\_by | Receipts and documents |
| `users`, `roles`, `audit_log` | user, action, table, row id, before, after, time | Who did what |

**Rules for the build**

- Money is stored as `NUMERIC(18,2)` in BDT; foreign amounts keep the original currency, the rate and the BDT value.
- `ledger_entries` is insert-only, enforced in code and by a database trigger. Corrections are reversals.
- A posting writes the voucher and all its entries in one database transaction, or nothing.
- A monthly balance summary table is refreshed on posting so reports over several years stay fast.

## Tech stack

Decision: a custom TypeScript app on Next.js and PostgreSQL, deployed with Docker on a VPS. One language from screen to database keeps it buildable by a small team with Claude Code, and PostgreSQL transactions guarantee a voucher posts completely or not at all.

| Layer | Choice | Why |
| --- | --- | --- |
| App (UI + API) | Next.js App Router, TypeScript | One codebase; server actions for forms |
| UI kit | Tailwind CSS, shadcn/ui, TanStack Table | Fast, consistent data-heavy screens |
| Database | PostgreSQL 16 | ACID transactions, exact `NUMERIC` money, triggers for insert-only ledger |
| ORM | Prisma, plus raw SQL views for reports | Migrations and type safety; SQL where reports need speed |
| Auth | Better Auth with role-based access and 2FA | Self-hosted, no per-user fees |
| Validation | Zod, shared by forms and server | Same rules on both sides |
| PDF | HTML templates rendered by headless Chromium (Playwright) | Pixel-exact Mushak 6.3 and vouchers with Noto Sans Bengali |
| Excel | ExcelJS | Report export and bank statement import |
| Files | Cloudflare R2 | Receipts and attachments |
| Email | Resend | Send invoices and statements |
| Hosting | VPS, Docker Compose, Nginx, Cloudflare DNS on an `erp.` subdomain | Same pattern as the website, low cost |
| Monitoring | Sentry, Uptime Kuma | Errors and downtime alerts |

**Architecture.** A modular monolith: folders for `ledger`, `parties`, `projects`, `sales`, `purchases`, `banking`, `tax`, `reports`. Only `ledger/postVoucher()` writes ledger entries; every other module calls it. Phase 2+ modules (inventory, CRM, payroll) are new folders that call the same function.

**Alternative considered.** ERPNext and Odoo already ship double-entry accounting, and both have paid or community Bangladesh Mushak VAT add-ons ([Frappe](https://cloud.frappe.io/marketplace/apps/vat_compliance), [Odoo](https://apps.odoo.com/apps/modules/18.0/l10n_bd_mushak_vat)). They reach go-live sooner but need Python framework skills to customise milestone billing and Bangladeshi voucher layouts, and the team would not own the code. The custom build is chosen for ownership and fit; the cost is 10–12 weeks of build and full responsibility for accounting correctness, covered by the tests in the delivery plan.

## Non-functional requirements

The books must be correct, traceable and recoverable before they are fast or pretty.

| Area | Requirement |
| --- | --- |
| Correctness | Automated tests prove every posting balances; a nightly job checks total debit equals total credit and emails Admin if not |
| Audit trail | Every create, edit, submit, approve and reverse is logged with user, time and before/after values; posted entries are never edited or deleted |
| Period lock | Admin locks a month after close; unlocking needs a written reason, which is logged |
| Security | HTTPS only; 2FA for Admin and Accountant; server-side permission checks; 30-minute idle logout; login rate limiting |
| Backups | Nightly database dump to Cloudflare R2, 30 days kept; a restore test every month |
| Currency and numbers | BDT with the ৳ sign and lakh/crore grouping (12,34,567.00); amount in words in Taka and paisa |
| Dates and fiscal year | DD/MM/YYYY; Bangladesh fiscal year 1 July – 30 June |
| Language | English interface at launch, all labels in translation files so Bangla can be added; PDFs embed Noto Sans Bengali for Bangla names and addresses |
| Performance | Any report over 3 years of data opens in under 3 seconds; long lists paginate |
| Devices | Expense entry and dashboard work on a phone; data entry screens target a laptop |
| Retention | Nothing is hard-deleted; deactivated records stay in reports |

## Delivery plan

Phase 1 goes live in week 13 and replaces the old books after a one-month parallel run; each stage ends with a demo to the accounts team and passing posting tests.

| Stage | Weeks | Scope |
| --- | --- | --- |
| Setup, login, chart of accounts | 1 | Repo, Docker, auth, roles, default chart of accounts |
| Vouchers, ledger, approvals | 2–3 | Vouchers, posting service, approvals, period lock, opening balances |
| Invoices, receipts, milestones | 4–5 | Customers, Mushak 6.3 invoices, receipts, milestone billing, AR aging |
| Bills, payments, VDS, imports | 6–7 | Suppliers, bills, payments, VDS/TDS, import landed cost |
| Banks, cheques, expenses | 8 | Bank, cash, wallets, cheque register, reconciliation, expenses |
| Projects, tax books, reports | 9–10 | Project P&L, Mushak 6.1/6.2 books, reports, dashboard |
| Testing, opening balances | 11–12 | Testing with the accounts team, opening balances |
| Go-live and parallel run | 13–16 | Live use alongside the old books until the trial balance matches |

The ledger is built first because every later stage posts through it. Two gates control the switch:

- **Go-live (start of week 13):** all posting-rule tests pass, opening balances agree with the old books, and the accounts team signs off after testing.
- **Old books off (end of week 16):** for the parallel month, the trial balance, bank balances and receivables match the old system.

After Phase 1: inventory and purchasing (Phase 2), sales and CRM with website quotation sync (Phase 3), HR and payroll (Phase 4), each planned with its own PRD.

## Open questions

These answers change the build; the accounts team and MD should settle them before week 1.

- [ ] What is used for accounts today (Tally, Excel, other), and should go-live be 1 July 2027 (new fiscal year) or the start of an earlier month?
- [ ] Is the company VAT-registered with a BIN, and which sales are standard-rated, reduced or exempt?
- [ ] Does the VAT consultant accept Mushak 6.3 issued electronically from this ERP, or must a printed challan also be kept?
- [ ] How many bank accounts and mobile wallets are in use?
- [ ] What milestone split, retention % and defect liability period do contracts usually use?
- [ ] Who approves payments, and is ৳50,000 the right approval limit?
- [ ] Should project managers see their project's margin, or only costs?
- [ ] Does the auditor need specific report formats or a fixed chart of accounts?
- [ ] Host on the same server as the website or a separate VPS?
- [ ] Confirm the custom build over ERPNext/Odoo after reading this PRD.

## Sources

- [Exclusive Solutions Ltd. website](https://www.exclusivesolutionsltd.com/) — services, products, prices, projects, customers
- [PwC Tax Summaries: Bangladesh, other taxes](https://taxsummaries.pwc.com/bangladesh/corporate/other-taxes) — VAT rate, Mushak 6.1/6.2/6.3/6.6/9.1, VDS withholding entities
- [Financial Express: NBR cuts solar equipment import tax to 1%](https://thefinancialexpress.com.bd/trade/nbr-cuts-solar-equipment-import-tax-to-1pc) — September 2026 solar import concession
- [Frappe Cloud: Bangladesh VAT Compliance](https://cloud.frappe.io/marketplace/apps/vat_compliance) and [Odoo: Bangladesh Mushak VAT](https://apps.odoo.com/apps/modules/18.0/l10n_bd_mushak_vat) — off-the-shelf alternatives
