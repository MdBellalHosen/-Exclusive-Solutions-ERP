# Go-live runbook

How Exclusive Solutions moves its books into the ERP (PRD weeks 11–16). The **Go-live** page in the app tracks every step; this page explains them.

## 1. Before go-live day

1. **Company details** (Settings → Company): legal name, BIN and address. They print on every Mushak 6.3.
2. **Users** (Settings → Users & roles): one login per person, with the right role. Every Admin and Accountant sets up two-step sign-in.
3. **Bank accounts and wallets** (Cash & bank): add each bank account, bKash and Nagad the company uses.
4. **Tax rates** (Settings → Tax rates): check the VAT, VDS and TDS rates in effect on the go-live date.
5. **Lists** (Settings → Import): download each template, fill it from Tally or Excel, save as CSV UTF-8, **Check the file**, then **Import**. Do customers, then suppliers, then employees. Projects are entered on the Projects page.

## 2. On go-live day

Take the old books' closing figures from the day before go-live.

1. **Unpaid customer invoices** and **unpaid supplier bills**: import them (Settings → Import) or enter them one by one (Opening balances, steps 1–2). Each keeps its old number, date and due date, so aging is right from the first day.
2. **Advances** (Opening balances, step 3):
   - advances customers paid us;
   - advances we paid suppliers;
   - petty cash each employee holds, or what the company owes them.
3. **Account balances** (Opening balances, step 4, Admin): every other line of the old trial balance. The form starts with 3900 Opening balances clearing already filled in; it stands in for everything entered in steps 1–3. It only posts when debit equals credit.
4. **Lock the months before go-live** (Settings → Periods) so nothing can be posted into them.
5. **Compare with the old books** (Go-live → Compare):
   - Upload the old trial balance with **Against the opening balances only** ticked.
   - Write this system's account code next to each line first, so lines match by code.
   - Every row must agree.
   - Customer and supplier balances can be compared the same way.

If a figure is wrong, remove the entry on the Opening balances page and enter it again. For the account balances, reverse the voucher and post it again. Then compare again.

## 3. Testing with the accounts team

Before signing off, run real documents from a recent week through the system and check each result against the old books:

- [ ] A Mushak 6.3 invoice with VAT and retention, printed
- [ ] A milestone invoice raised from a project
- [ ] A receipt by cheque with VDS and AIT deducted, and the Mushak 6.6 number entered
- [ ] A cheque that bounces
- [ ] A local bill with VAT, paid with VDS and TDS withheld (Mushak 6.6 issued)
- [ ] An import in USD with its landed costs (duty, import VAT, AT, C&F), paid at a different rate
- [ ] A credit note and a debit note
- [ ] An expense claim from a phone with a receipt photo, approved by the project manager and the accountant
- [ ] Petty cash given to an employee and settled by their claims
- [ ] A bank statement imported and reconciled
- [ ] The month's VAT return figures (Mushak 9.1), sales book and purchase book, checked by the VAT consultant
- [ ] Profit and loss, balance sheet and trial balance for the month
- [ ] A project's budget against actual and its profit

Then an Accountant and an Admin **sign off** on the Go-live page. The page only allows sign-off when every required item is ticked.

## 4. Parallel run (weeks 13–16)

Keep the old books going for one month alongside the ERP. At month end, use Go-live → Compare without ticking "opening balances only":

- the trial balance;
- bank balances (they are lines of the trial balance);
- what each customer owes;
- what we owe each supplier.

When all of them agree, the old books can be switched off.
