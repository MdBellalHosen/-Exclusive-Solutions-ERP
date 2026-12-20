/**
 * Demo data: about six months of a solar EPC company's books, for trying the ERP out or showing it.
 *
 * Everything is entered through the same functions the screens use, by demo users in their own
 * roles, so every rule applies and the ledger balances: opening balances and unpaid documents at
 * go-live, customers, suppliers, projects with milestones and budgets, invoices, receipts (with
 * VAT and income tax deducted, cheques and an advance), an import with its landed cost, local
 * bills and payments, a credit note and a debit note, expense claims and staff advances, salaries,
 * rent and other vouchers, recurring rent and an O&M contract, and the first months locked.
 * Some things are left waiting on purpose (a submitted voucher, drafts, claims, a cheque, unpaid
 * bills) so the dashboard has something to show.
 *
 * Only for empty books in a database kept for demos: ledger entries cannot be deleted.
 */
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fiscalYearFor } from "../../lib/fiscal-year.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import type { RoleName } from "../../lib/permissions.ts";
import { dayInMonth } from "../../lib/recurring.ts";
import { addDays } from "../../lib/report-periods.ts";
import { addMoneyAccount } from "../banking/books.ts";
import { bounceCheque, clearCheque } from "../banking/cheques.ts";
import { decideClaim, PAID_BY_EMPLOYEE, submitClaim } from "../expenses/claims.ts";
import { createEmployee, moveAdvance } from "../expenses/employees.ts";
import { LedgerError } from "../ledger/errors.ts";
import { lockPeriod } from "../ledger/periods.ts";
import { createRecurringFromVoucher, generateDueVouchers } from "../ledger/recurring.ts";
import type { Actor, Db, VoucherLineInput } from "../ledger/types.ts";
import { createDraftVoucher, postOpeningBalances, postVoucher, submitVoucher } from "../ledger/vouchers.ts";
import { createCustomer, type CustomerInput } from "../parties/customers.ts";
import { createSupplier, type SupplierInput } from "../parties/suppliers.ts";
import { setProjectBudget } from "../projects/costing.ts";
import { createProject, invoiceMilestone, setMilestones, setProgress, updateProject, type ProjectInput } from "../projects/projects.ts";
import { recordMovement, saveStockItem } from "../inventory/stock.ts";
import { createDraftBill, postBill, type BillLineInput } from "../purchases/bills.ts";
import { createDraftDebitNote, postDebitNote } from "../purchases/debit-notes.ts";
import { paySupplier } from "../purchases/payments.ts";
import { createDraftCreditNote, postCreditNote } from "../sales/credit-notes.ts";
import { createDraftInvoice, postInvoice, type InvoiceLineInput } from "../sales/invoices.ts";
import { applyAdvance, recordReceipt } from "../sales/receipts.ts";
import { createRecurringFromInvoice, generateDueInvoices } from "../sales/recurring-invoices.ts";
import { provisionUser } from "../users/service.ts";
import { updateCompanyDetails } from "./company.ts";
import { recordOpeningBill, recordOpeningInvoice } from "./opening-documents.ts";
import { ensureFiscalYear } from "./seed-company.ts";

export type DemoOptions = {
  companyId: string;
  /** The business date the demo runs up to; its six months end in this month. */
  today: string;
  /** Password for every demo user (at least 12 characters). */
  password: string;
  /** Domain of the demo users' email addresses. */
  emailDomain?: string;
};

export const DEMO_USERS = [
  { key: "admin", name: "Tanvir Ahmed", role: "ADMIN" },
  { key: "accountant", name: "Farhana Islam", role: "ACCOUNTANT" },
  { key: "assistant", name: "Rakib Hasan", role: "ACCOUNTS_ASSISTANT" },
  { key: "pm", name: "Rafiq Hasan", role: "PROJECT_MANAGER" },
  { key: "engineer", name: "Sumon Mia", role: "PROJECT_MANAGER" },
  { key: "auditor", name: "Nusrat Jahan", role: "AUDITOR" },
] as const satisfies readonly { key: string; name: string; role: RoleName }[];

type Line = [description: string, quantity: string, unit: string | null, unitPrice: string, account: string, vat: boolean];
type BillLine = [description: string, quantity: string, unitPrice: string, account: string, vat: boolean, costType?: string];

const paisaOf = (value: { toString(): string }) => toPaisa(value.toString());

export async function seedDemo(db: Db, options: DemoOptions) {
  const { companyId, today } = options;
  const domain = options.emailDomain ?? "demo.test";

  const [vouchers, parties] = await Promise.all([db.voucher.count({ where: { companyId } }), db.party.count({ where: { companyId } })]);
  if (vouchers > 0 || parties > 0) {
    throw new LedgerError(
      "INVALID_STATUS",
      "These books already have vouchers or parties. Demo data only goes into empty books: use a separate database for the demo.",
    );
  }

  // Six months, ending in the month of `today`. Dates later than today are brought back to today.
  const first = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 - 5;
  const on = (month: number, day: number) => {
    const index = first + month;
    const date = dayInMonth(Math.floor(index / 12), (index % 12) + 1, day);
    return date > today ? today : date;
  };
  const goLive = on(0, 1);
  for (const date of [goLive, today]) await ensureFiscalYear(db, companyId, fiscalYearFor(date));
  // The starting tax rates take effect from the year the seed was run in; the demo starts earlier.
  const yearStart = toDbDate(fiscalYearFor(goLive).startDate);
  await db.taxRate.updateMany({ where: { companyId, effectiveFrom: { gt: yearStart } }, data: { effectiveFrom: yearStart } });

  // --- people -----------------------------------------------------------------------------------
  const users: Record<(typeof DEMO_USERS)[number]["key"], Actor> = {} as never;
  for (const person of DEMO_USERS) {
    const { user } = await provisionUser(db, { companyId, email: `${person.key}@${domain}`, name: person.name, role: person.role, password: options.password });
    users[person.key] = { id: user.id, roles: [person.role] };
  }
  const { admin, accountant, assistant, pm, engineer } = users;

  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!company.bin || !company.address) {
    await updateCompanyDetails(
      db,
      companyId,
      {
        name: company.name,
        bin: company.bin ?? "004567891-0101",
        tin: company.tin ?? "123456789012",
        address: company.address ?? "House 533, Road 11, Baridhara DOHS, Dhaka-1206",
        phone: company.phone,
        email: company.email,
      },
      admin,
    );
  }

  const dbbl = await addMoneyAccount(db, { companyId, kind: "BANK", name: "Dutch-Bangla Bank 1102 (Baridhara)" }, admin);
  const accountIds = new Map((await db.account.findMany({ where: { companyId }, select: { id: true, code: true } })).map((a) => [a.code, a.id]));
  const account = (code: string) => {
    const id = accountIds.get(code);
    if (!id) throw new LedgerError("NOT_FOUND", `Account ${code} is missing.`);
    return id;
  };
  const vat = (await db.taxRate.findFirstOrThrow({ where: { companyId, code: "VAT-STD" } })).id;
  const [cash, bank, bkash] = [account("1110"), account("1130"), account("1140")];

  // --- customers and suppliers ------------------------------------------------------------------
  const customer = async (name: string, customerType: string, extra: Partial<CustomerInput> = {}) =>
    (await createCustomer(db, { companyId, name, customerType, ...extra }, accountant)).id;
  const sonargaon = await customer("Sonargaon Agro Foods Ltd.", "INDUSTRIAL", { bin: "002233445-0101", contactPerson: "Mahmudul Karim", phone: "01711-234567", withholdsVat: true, withholdsIncomeTax: true, address: "Tarabo, Rupganj, Narayanganj" });
  const padma = await customer("Padma Textiles Ltd.", "INDUSTRIAL", { bin: "003344556-0102", contactPerson: "Shahidul Islam", phone: "01819-345678", withholdsIncomeTax: true, address: "BSCIC, Narayanganj" });
  const bogura = await customer("Bogura Cold Storage Ltd.", "INDUSTRIAL", { bin: "001112223-0101", phone: "01713-456789", address: "Sherpur Road, Bogura" });
  const greenValley = await customer("Green Valley School & College", "COMMERCIAL", { phone: "01912-567890", address: "Uttara Sector 7, Dhaka" });
  const health = await customer("Upazila Health Complex, Savar", "GOVERNMENT", { withholdsVat: true, withholdsIncomeTax: true, address: "Savar, Dhaka" });
  const kamrul = await customer("Kamrul Hassan", "RESIDENTIAL", { phone: "01715-678901", address: "Road 71, Gulshan 2, Dhaka" });
  const purbachal = await customer("Purbachal Housing Society", "COMMERCIAL", { phone: "01611-789012", address: "Sector 4, Purbachal, Dhaka" });
  const walkIn = await customer("Walk-in customers", "RESIDENTIAL");

  const supplier = async (name: string, extra: Partial<SupplierInput> = {}) => (await createSupplier(db, { companyId, name, ...extra }, accountant)).id;
  const sunrise = await supplier("Sunrise PV Technology Co., Ltd.", { isForeign: true, currency: "USD", address: "Changzhou, Jiangsu, China", bankDetails: "Bank of China, Changzhou branch" });
  const customs = await supplier("Chattogram Customs House");
  const seaport = await supplier("Seaport C&F Agency", { bin: "003456789-0103", phone: "01811-890123" });
  const karnaphuli = await supplier("Karnaphuli Cable Industries", { bin: "004455667-0101", phone: "01755-901234" });
  const bengalSteel = await supplier("Bengal Steel Structures", { bin: "005566778-0101", phone: "01766-012345" });
  const rupsha = await supplier("Rupsha Batteries Ltd.", { bin: "006677889-0101" });
  const apex = await supplier("Apex Civil Works", { bin: "007788990-0101", vdsRateCode: "VDS-S004", phone: "01777-123456" });
  const shapla = await supplier("Shapla Logistics", { phone: "01788-234567" });
  const mohona = await supplier("Mohona Electrical Store", { phone: "01799-345678" });

  // --- go-live: opening balances and what was unpaid in the old books ---------------------------
  const before = (days: number) => addDays(goLive, -days);
  await postOpeningBalances(
    db,
    {
      companyId,
      date: goLive,
      lines: [
        { accountId: cash, debit: "85000" },
        { accountId: bank, debit: "4250000" },
        { accountId: dbbl.id, debit: "1250000" },
        { accountId: account("1510"), debit: "3200000" },
        { accountId: account("1520"), debit: "650000" },
        { accountId: account("1530"), debit: "480000" },
        { accountId: account("1590"), credit: "620000" },
        { accountId: account("2510"), credit: "2500000" },
        { accountId: account("3100"), credit: "5000000" },
        // Unpaid invoices (18,75,000 with retention) less unpaid bills (10,35,000), brought in below.
        { accountId: account("3900"), debit: "840000" },
        { accountId: account("3200"), credit: "2635000" },
      ],
    },
    admin,
  );
  const oldInvoice = await recordOpeningInvoice(db, { companyId, goLiveDate: goLive, customerId: sonargaon, number: "ES-2425-118", date: before(40), dueDate: before(10), amount: "1150000" }, accountant);
  await recordOpeningInvoice(db, { companyId, goLiveDate: goLive, customerId: padma, number: "ES-2425-124", date: before(75), dueDate: addDays(goLive, 20), amount: "640000", retention: "85000" }, accountant);
  const oldBill = await recordOpeningBill(db, { companyId, goLiveDate: goLive, supplierId: rupsha, number: "RB-5521", date: before(30), dueDate: addDays(goLive, 15), amount: "920000" }, accountant);
  await recordOpeningBill(db, { companyId, goLiveDate: goLive, supplierId: karnaphuli, number: "KCI-0912", date: before(20), dueDate: addDays(goLive, 10), amount: "115000" }, accountant);

  // --- projects ---------------------------------------------------------------------------------
  const project = async (code: string, name: string, customerId: string, type: string, status: string, contractValue: string, managerId: string, extra: Partial<ProjectInput> = {}) =>
    (await createProject(db, { companyId, code, name, customerId, type, status, contractValue, managerId, startDate: on(0, 10), ...extra }, accountant)).id;
  const prj1 = await project("PRJ-2601", "Sonargaon Agro 250 kW rooftop", sonargaon, "ROOFTOP", "RUNNING", "12500000", pm.id, { capacityKw: "250", district: "Narayanganj", retentionPercent: "5", defectLiabilityMonths: "12" });
  const prj2 = await project("PRJ-2602", "Padma Textiles 500 kW rooftop", padma, "ON_GRID", "RUNNING", "24000000", pm.id, { capacityKw: "500", district: "Narayanganj", retentionPercent: "5", defectLiabilityMonths: "12" });
  const prj3 = await project("PRJ-2603", "Green Valley 60 kW hybrid with battery", greenValley, "HYBRID", "RUNNING", "4800000", engineer.id, { capacityKw: "60", capacityKwh: "120", district: "Dhaka" });
  const prj4 = await project("PRJ-2604", "Gulshan residence 10 kW off-grid", kamrul, "OFF_GRID", "COMMISSIONED", "1150000", engineer.id, { capacityKw: "10", capacityKwh: "20", district: "Dhaka", commissioningDate: on(2, 20) });
  await project("PRJ-2605", "Savar health complex 40 kW solar", health, "ON_GRID", "PLANNED", "3600000", pm.id, { capacityKw: "40", district: "Dhaka", startDate: on(5, 1) });

  // Two small jobs finished and closed, two more under way, and one the customer called off.
  const base6 = { code: "PRJ-2606", name: "Purbachal Housing 25 kW rooftop", customerId: purbachal, type: "ROOFTOP", contractValue: "2200000", managerId: engineer.id, capacityKw: "25", district: "Dhaka", startDate: on(0, 5), commissioningDate: on(2, 10) };
  const base7 = { code: "PRJ-2607", name: "Bogura Cold Storage 160 kWh battery backup", customerId: bogura, type: "BESS", contractValue: "5200000", managerId: pm.id, capacityKw: "80", capacityKwh: "160", district: "Bogura", startDate: on(0, 15), commissioningDate: on(3, 18) };
  const prj6 = (await createProject(db, { companyId, status: "RUNNING", ...base6 }, accountant)).id;
  const prj7 = (await createProject(db, { companyId, status: "RUNNING", ...base7 }, accountant)).id;
  const prj8 = await project("PRJ-2608", "Padma warehouse 120 kW rooftop", padma, "ROOFTOP", "RUNNING", "6000000", pm.id, { capacityKw: "120", district: "Narayanganj", startDate: on(2, 5) });
  const prj9 = await project("PRJ-2609", "Green Valley EV charging station", greenValley, "EV_CHARGING", "RUNNING", "1800000", engineer.id, { capacityKw: "60", district: "Dhaka", startDate: on(4, 10) });
  await project("PRJ-2610", "Gulshan residence 5 kW extension", kamrul, "OFF_GRID", "CANCELLED", "450000", engineer.id, { capacityKw: "5", district: "Dhaka", startDate: on(3, 1) });

  await setProgress(db, prj8, companyId, "92", pm);
  await setProgress(db, prj9, companyId, "25", engineer);
  await setProgress(db, prj1, companyId, "78", accountant);
  await setProgress(db, prj2, companyId, "42", accountant);
  await setProgress(db, prj3, companyId, "60", engineer);

  // --- inventory: received, then issued to the projects -----------------------------------------
  const stock = async (sku: string, name: string, category: string, unit: string, unitCost: string, reorderLevel: string, received: string, issued: [string | null, string][]) => {
    const { id } = await saveStockItem(db, null, { companyId, sku, name, category, unit, unitCost, reorderLevel }, assistant);
    await recordMovement(db, { companyId, itemId: id, type: "IN", date: on(1, 8), quantity: received, note: "Received at the Baridhara store" }, assistant);
    for (const [i, [projectId, quantity]] of issued.entries()) {
      await recordMovement(db, { companyId, itemId: id, type: "OUT", date: on(2 + i, 6), quantity, projectId, note: projectId ? "Issued to site" : "Shop sale" }, assistant);
    }
  };
  await stock("PV-585", "585 W mono solar panel", "PANEL", "pcs", "17400", "100", "980", [[prj1, "427"], [prj2, "310"], [prj8, "150"]]);
  await stock("INV-110", "110 kW on-grid inverter", "INVERTER", "pcs", "685000", "2", "7", [[prj1, "2"], [prj2, "3"]]);
  await stock("INV-5H", "5 kW hybrid inverter", "INVERTER", "pcs", "118000", "3", "14", [[null, "9"]]);
  await stock("BAT-48200", "48 V 200 Ah LiFePO4 battery", "BATTERY", "pcs", "245000", "4", "12", [[prj3, "6"], [prj4, "2"]]);
  await stock("GI-RAIL", "GI mounting rail, 4.2 m", "STRUCTURE", "pcs", "2150", "150", "1200", [[prj1, "520"], [prj2, "410"]]);
  await stock("CBL-DC6", "DC solar cable 6 mm²", "CABLE", "m", "118", "1000", "11500", [[prj1, "4000"], [prj2, "5200"]]);
  await stock("MC4", "MC4 connector pair", "ACCESSORY", "pair", "145", "200", "1500", [[prj1, "860"], [prj2, "640"]]);

  const milestones = async (projectId: string, split: [string, string, string][]) => {
    await setMilestones(db, projectId, companyId, split.map(([name, trigger, percent]) => ({ name, trigger, percent })), accountant);
    return db.projectMilestone.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" }, select: { id: true } });
  };
  const epc = [["Advance", "ADVANCE", "30"], ["On delivery of equipment", "DELIVERY", "50"], ["On commissioning", "COMMISSIONING", "20"]] as [string, string, string][];
  const [m1Advance, m1Delivery] = await milestones(prj1, epc);
  const [m2Advance] = await milestones(prj2, epc);
  const [m3Advance, m3Delivery] = await milestones(prj3, [["Advance", "ADVANCE", "40"], ["On delivery", "DELIVERY", "40"], ["On handover", "COMMISSIONING", "20"]]);
  const [m4Advance, m4Delivery, m4Handover] = await milestones(prj4, [["Advance", "ADVANCE", "50"], ["On delivery", "DELIVERY", "40"], ["On handover", "COMMISSIONING", "10"]]);

  const half = [["Advance", "ADVANCE", "50"], ["On handover", "COMMISSIONING", "50"]] as [string, string, string][];
  const [m6Advance, m6Handover] = await milestones(prj6, half);
  const [m7Advance, m7Handover] = await milestones(prj7, half);
  const [m8Advance, m8Delivery] = await milestones(prj8, epc);
  const [m9Advance] = await milestones(prj9, half);

  const budget = (projectId: string, budgets: Record<string, string>) => setProjectBudget(db, { companyId, projectId, budgets }, accountant);
  await budget(prj1, { EQUIPMENT: "6200000", STRUCTURE: "1100000", CABLING: "650000", LABOUR: "900000", TRANSPORT: "180000", OTHER: "120000" });
  await budget(prj2, { EQUIPMENT: "12500000", STRUCTURE: "2100000", CABLING: "1200000", LABOUR: "1600000", TRANSPORT: "300000", OTHER: "250000" });
  await budget(prj3, { EQUIPMENT: "2900000", STRUCTURE: "250000", CABLING: "180000", LABOUR: "300000", TRANSPORT: "60000", OTHER: "40000" });
  await budget(prj4, { EQUIPMENT: "620000", STRUCTURE: "60000", CABLING: "40000", LABOUR: "70000", TRANSPORT: "15000", OTHER: "10000" });

  await budget(prj6, { EQUIPMENT: "1250000", STRUCTURE: "180000", LABOUR: "120000", OTHER: "30000" });
  await budget(prj7, { EQUIPMENT: "3600000", CABLING: "150000", LABOUR: "220000", OTHER: "50000" });
  await budget(prj8, { EQUIPMENT: "3500000", STRUCTURE: "450000", CABLING: "280000", LABOUR: "350000", OTHER: "60000" });
  await budget(prj9, { EQUIPMENT: "1050000", CABLING: "90000", LABOUR: "140000", OTHER: "30000" });

  // --- helpers for documents --------------------------------------------------------------------
  type Sold = { id: string; owed: bigint; vat: bigint; value: bigint };
  const posted = async (id: string): Promise<Sold> => {
    await postInvoice(db, id, companyId, accountant);
    const invoice = await db.invoice.findUniqueOrThrow({ where: { id }, select: { total: true, retentionAmount: true, vatTotal: true, subtotal: true } });
    return { id, owed: paisaOf(invoice.total) - paisaOf(invoice.retentionAmount), vat: paisaOf(invoice.vatTotal), value: paisaOf(invoice.subtotal) };
  };
  const sell = async (customerId: string, date: string, lines: Line[], extra: { projectId?: string; days?: number } = {}) => {
    const invoiceLines: InvoiceLineInput[] = lines.map(([description, quantity, unit, unitPrice, code, withVat]) => ({
      description,
      quantity,
      unit,
      unitPrice,
      vatRateId: withVat ? vat : null,
      incomeAccountId: account(code),
    }));
    const { id } = await createDraftInvoice(db, { companyId, customerId, projectId: extra.projectId ?? null, date, dueDate: addDays(date, extra.days ?? 15), lines: invoiceLines }, assistant);
    return posted(id);
  };
  const bill = async (milestoneId: string, date: string) => posted((await invoiceMilestone(db, milestoneId, companyId, date, assistant)).id);

  /** Money in for whole invoices; `tax` deducts VAT (VDS) and income tax (AIT) as a withholding customer would. */
  const receive = async (
    customerId: string,
    date: string,
    invoices: Sold[],
    options: { into?: string; tax?: boolean; cheque?: string; charges?: string; extra?: bigint; reference?: string } = {},
  ) => {
    let received = 0n;
    const allocations = invoices.map((invoice) => {
      const vds = options.tax ? invoice.vat : 0n;
      const ait = options.tax ? (invoice.value * 5n) / 100n : 0n;
      received += invoice.owed - vds - ait;
      return { invoiceId: invoice.id, amount: fromPaisa(invoice.owed), vds: vds ? fromPaisa(vds) : null, ait: ait ? fromPaisa(ait) : null, certificateNo: vds ? `M66-${date.slice(2, 4)}${date.slice(5, 7)}-${invoice.id.slice(-4)}` : null };
    });
    received += options.extra ?? 0n;
    return recordReceipt(
      db,
      {
        companyId,
        customerId,
        date,
        depositAccountId: options.into ?? bank,
        amountReceived: fromPaisa(received),
        charges: options.charges ?? null,
        reference: options.reference ?? null,
        cheque: options.cheque ? { number: options.cheque, bankName: "Islami Bank Bangladesh", date } : null,
        allocations,
      },
      accountant,
    );
  };

  type Bought = { id: string; total: string };
  const buy = async (supplierId: string, number: string, date: string, lines: BillLine[], extra: { projectId?: string; fxRate?: string; importBillId?: string; days?: number } = {}): Promise<Bought> => {
    const billLines: BillLineInput[] = lines.map(([description, quantity, unitPrice, code, withVat, costType]) => ({
      description,
      quantity,
      unitPrice,
      vatRateId: withVat ? vat : null,
      accountId: account(code),
      costType: costType ?? null,
    }));
    const { id } = await createDraftBill(
      db,
      {
        companyId,
        supplierId,
        supplierInvoiceNo: number,
        projectId: extra.projectId ?? null,
        date,
        dueDate: addDays(date, extra.days ?? 30),
        fxRate: extra.fxRate ?? null,
        importBillId: extra.importBillId ?? null,
        lines: billLines,
      },
      assistant,
    );
    await postBill(db, id, companyId, accountant);
    const saved = await db.bill.findUniqueOrThrow({ where: { id }, select: { total: true, foreignTotal: true } });
    return { id, total: (saved.foreignTotal ?? saved.total).toString() };
  };
  /** A supplier payment by the Accountant; one above the approval limit waits for the Admin, who approves it. */
  const approved = async (payment: { voucherId: string; status: "POSTED" | "SUBMITTED" }) => {
    if (payment.status === "SUBMITTED") await postVoucher(db, payment.voucherId, companyId, admin);
    return payment;
  };
  const pay = async (supplierId: string, date: string, bills: Bought[], options: { from?: string; cheque?: string; fxRate?: string; charges?: string } = {}) =>
    approved(await paySupplier(
      db,
      {
        companyId,
        supplierId,
        date,
        paidFromAccountId: options.from ?? bank,
        fxRate: options.fxRate ?? null,
        charges: options.charges ?? null,
        cheque: options.cheque ? { number: options.cheque, bankName: "Dutch-Bangla Bank", date } : null,
        allocations: bills.map((b) => ({ billId: b.id, amount: b.total })),
      },
      accountant,
    ));

  /** A hand-entered voucher, drafted by the assistant and posted (an Admin approves large payments). */
  const voucher = async (type: "PAYMENT" | "RECEIPT" | "JOURNAL" | "CONTRA", date: string, narration: string, lines: VoucherLineInput[], status: "POSTED" | "SUBMITTED" | "DRAFT" = "POSTED") => {
    const { id } = await createDraftVoucher(db, { companyId, type, date, narration, lines }, assistant);
    if (status === "DRAFT") return id;
    await submitVoucher(db, id, companyId, assistant);
    if (status === "SUBMITTED") return id;
    const amount = lines.reduce((sum, l) => sum + toPaisa(String(l.debit ?? 0)), 0n);
    await postVoucher(db, id, companyId, type === "PAYMENT" && amount > toPaisa("50000") ? admin : accountant);
    return id;
  };

  // --- month by month ---------------------------------------------------------------------------
  // Old balances are settled first.
  await receive(sonargaon, on(0, 8), [{ id: oldInvoice.id, owed: toPaisa("1150000"), vat: 0n, value: 0n }], { reference: "Old invoice ES-2425-118" });
  await pay(rupsha, on(0, 9), [{ id: oldBill.id, total: "920000" }], { cheque: "004211" });

  // Rent, repeated every month from the first one.
  const rentId = await voucher("PAYMENT", on(0, 5), "Office rent, Baridhara DOHS", [
    { accountId: account("6200"), debit: "45000", narration: "Office rent" },
    { accountId: bank, credit: "45000" },
  ]);
  await createRecurringFromVoucher(db, { companyId, voucherId: rentId, name: "Office rent", dayOfMonth: 5, startDate: on(0, 6) }, accountant);

  // O&M contract for Bogura Cold Storage, billed monthly.
  const om = await sell(bogura, on(0, 1), [["Monthly O&M, 150 kW rooftop plant", "1", "month", "35000", "4400", true]], { days: 10 });
  await createRecurringFromInvoice(db, { companyId, invoiceId: om.id, name: "O&M Bogura Cold Storage", everyMonths: 1, dayOfMonth: 1, startDate: on(0, 2) }, accountant);
  await receive(bogura, on(0, 12), [om], { reference: "O&M" });

  // Projects: advances, the import, deliveries.
  const a1 = await bill(m1Advance.id, on(0, 12));
  const a2 = await bill(m2Advance.id, on(0, 18));
  await receive(sonargaon, on(0, 26), [a1], { tax: true, cheque: "771204" });
  await receive(padma, on(1, 3), [a2], { reference: "EFT" });
  const a3 = await bill(m3Advance.id, on(0, 22));
  await receive(greenValley, on(0, 28), [a3], { into: dbbl.id });
  const a4 = await bill(m4Advance.id, on(1, 2));
  await receive(kamrul, on(1, 4), [a4], { into: bkash, charges: "1150" });

  const panels = await buy(
    sunrise,
    "SPV-PI-26118",
    on(1, 6),
    [
      ["585 W bifacial panels", "640", "61.5", "5100", false],
      ["100 kW string inverters", "4", "2350", "5100", false],
    ],
    { projectId: prj1, fxRate: "121.85", days: 45 },
  );
  await buy(customs, "BOE C-55120", on(1, 20), [
    ["Customs duty", "1", "60500", "5200", false, "CUSTOMS_DUTY"],
    ["Import VAT", "1", "742000", "5200", false, "IMPORT_VAT"],
    ["Advance tax", "1", "247300", "5200", false, "ADVANCE_TAX"],
    ["Advance income tax", "1", "247300", "5200", false, "ADVANCE_INCOME_TAX"],
  ], { importBillId: panels.id, days: 0 });
  const clearing = await buy(seaport, "SCF-6.3-3307", on(1, 22), [["Clearing and forwarding commission", "1", "28000", "5200", true, "CF_AGENT"]], { importBillId: panels.id, days: 15 });
  await pay(sunrise, on(2, 4), [panels], { fxRate: "122.40", charges: "3500" });
  await pay(seaport, on(2, 6), [clearing]);

  const steel1 = await buy(bengalSteel, "BSS-6.3-1188", on(1, 10), [["GI mounting structure, 250 kW", "1", "985000", "5150", true]], { projectId: prj1 });
  const cable1 = await buy(karnaphuli, "KCI-6.3-2231", on(1, 12), [["DC solar cable 6 mm², 4,000 m", "4000", "118", "5160", true], ["AC cable and lugs", "1", "86500", "5160", true]], { projectId: prj1 });
  const truck1 = await buy(shapla, "SL-0981", on(1, 14), [["Truck, Chattogram port to Tarabo site", "3", "28000", "5500", false]], { projectId: prj1, days: 7 });
  const d1 = await bill(m1Delivery.id, on(1, 25));
  await pay(shapla, on(1, 21), [truck1], { from: cash });
  await pay(bengalSteel, on(2, 8), [steel1], { cheque: "004218" });
  await pay(karnaphuli, on(2, 12), [cable1]);

  const batteries = await buy(rupsha, "RB-6.3-5602", on(1, 16), [["48 V 200 Ah LiFePO4 battery bank", "6", "245000", "5100", true], ["60 kW hybrid inverter", "1", "520000", "5100", true]], { projectId: prj3 });
  const d3 = await bill(m3Delivery.id, on(2, 2));
  await receive(greenValley, on(2, 15), [d3], { into: dbbl.id, cheque: "220391" });
  await pay(rupsha, on(2, 18), [batteries], { cheque: "004224" });

  const kit4 = await buy(rupsha, "RB-6.3-5611", on(1, 18), [["10 kW off-grid kit with 20 kWh battery", "1", "640000", "5100", true]], { projectId: prj4 });
  const d4 = await bill(m4Delivery.id, on(1, 28));
  await receive(kamrul, on(2, 3), [d4], { into: bkash, charges: "920" });
  await pay(rupsha, on(2, 20), [kit4]);
  const h4 = await bill(m4Handover.id, on(2, 22));
  await receive(kamrul, on(3, 2), [h4], { into: bkash, charges: "230" });

  // The smaller jobs: an advance, the equipment, and the rest when the work is handed over.
  const job = async (o: { projectId: string; customerId: string; into?: string; first: [string, string, string]; kit: [string, string, string, string]; last?: [string, string, string | null] }) => {
    const advance = await bill(o.first[0], o.first[1]);
    await receive(o.customerId, o.first[2], [advance], { into: o.into });
    const [number, bought, description, amount] = o.kit;
    const kit = await buy(rupsha, number, bought, [[description, "1", amount, "5100", true], ["Installation crew and site work", "1", String(Number(amount) / 10), "5300", false]], { projectId: o.projectId });
    await pay(rupsha, addDays(bought, 12) > today ? today : addDays(bought, 12), [kit]);
    if (!o.last) return;
    const rest = await bill(o.last[0], o.last[1]);
    if (o.last[2]) await receive(o.customerId, o.last[2], [rest], { into: o.into });
  };
  await job({ projectId: prj6, customerId: purbachal, first: [m6Advance.id, on(0, 8), on(0, 14)], kit: ["RB-6.3-5580", on(0, 18), "25 kW rooftop kit with structure", "1420000"], last: [m6Handover.id, on(2, 10), on(2, 24)] });
  await job({ projectId: prj7, customerId: bogura, first: [m7Advance.id, on(0, 20), on(1, 2)], kit: ["RB-6.3-5624", on(1, 24), "160 kWh LiFePO4 battery bank and inverter", "3550000"], last: [m7Handover.id, on(3, 18), on(4, 4)] });
  await job({ projectId: prj8, customerId: padma, first: [m8Advance.id, on(2, 8), on(2, 20)], kit: ["RB-6.3-5660", on(3, 4), "120 kW rooftop kit with structure and cable", "3900000"], last: [m8Delivery.id, on(3, 22), on(4, 15)] });
  await job({ projectId: prj9, customerId: greenValley, into: dbbl.id, first: [m9Advance.id, on(4, 12), on(4, 22)], kit: ["RB-6.3-5702", on(4, 26), "60 kW DC fast charger, first part", "480000"] });
  await updateProject(db, prj6, { companyId, status: "CLOSED", ...base6 }, accountant);
  await updateProject(db, prj7, { companyId, status: "CLOSED", ...base7 }, accountant);

  // Installation subcontractor, with VAT deducted at source (VDS) on payment.
  const civil1 = await buy(apex, "ACW-6.3-0441", on(2, 5), [["Installation labour, 250 kW rooftop", "1", "420000", "5400", true]], { projectId: prj1 });
  const civil2 = await buy(apex, "ACW-6.3-0457", on(3, 6), [["Installation labour, 60 kW hybrid", "1", "165000", "5400", true]], { projectId: prj3 });
  await pay(apex, on(3, 10), [civil1, civil2]);

  // Padma: the structure is ordered and partly paid ahead; a debit note for short delivery.
  await approved(await paySupplier(db, { companyId, supplierId: bengalSteel, date: on(2, 25), paidFromAccountId: bank, advance: "500000", allocations: [], narration: "Advance for 500 kW structure" }, accountant));
  const steel2 = await buy(bengalSteel, "BSS-6.3-1240", on(3, 14), [["GI mounting structure, 500 kW", "1", "1950000", "5150", true]], { projectId: prj2, days: 45 });
  const steelLine = await db.billLine.findFirstOrThrow({ where: { billId: steel2.id } });
  const { id: debitNote } = await createDraftDebitNote(
    db,
    { companyId, billId: steel2.id, date: on(3, 20), direction: "DECREASE", reason: "Short delivery: 24 rails missing", supplierDocNo: "BSS-DN-07", lines: [{ billLineId: steelLine.id, amount: "52000" }] },
    accountant,
  );
  await postDebitNote(db, debitNote, companyId, accountant);
  await buy(karnaphuli, "KCI-6.3-2290", on(4, 8), [["DC solar cable 6 mm², 7,500 m", "7500", "118", "5160", true]], { projectId: prj2 });
  await buy(shapla, "SL-1022", on(4, 10), [["Truck to Narayanganj site", "4", "18500", "5500", false]], { projectId: prj2, days: 10 });

  // Product sales to walk-in and small customers, one or two a month.
  const productSales: Sold[] = [];
  for (let m = 0; m < 6; m++) {
    productSales.push(
      await sell(walkIn, on(m, 7), [
        ["585 W solar panel", String(4 + m), "pcs", "17800", "4300", true],
        ["3 kW on-grid inverter", "1", "pcs", "68500", "4300", true],
        ["Installation", "1", "job", "15000", "4100", true],
      ]),
    );
  }
  for (const [m, sale] of productSales.entries()) {
    if (m < 5) await receive(walkIn, on(m, 9), [sale], { into: m % 2 ? cash : bkash, charges: m % 2 ? undefined : "450" });
  }
  // Two panels came back damaged from the second sale.
  const returned = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: productSales[1].id, lineNo: 1 } });
  const { id: creditNote } = await createDraftCreditNote(
    db,
    { companyId, invoiceId: productSales[1].id, date: on(1, 16), reason: "RETURN", reasonDetail: "Two panels cracked in transit", lines: [{ invoiceLineId: returned.id, quantity: "2" }] },
    assistant,
  );
  await postCreditNote(db, creditNote, companyId, accountant);

  // A bigger product order from Purbachal, paid partly ahead; and the government job billed by a cheque that bounced.
  const purbachalSale = await sell(purbachal, on(3, 12), [["Street light, 60 W solar", "40", "pcs", "21500", "4300", true]], { days: 30 });
  await recordReceipt(db, { companyId, customerId: purbachal, date: on(3, 2), depositAccountId: bank, amountReceived: "300000", reference: "Advance for street lights", allocations: [] }, accountant);
  await applyAdvance(db, { companyId, customerId: purbachal, date: on(3, 12), allocations: [{ invoiceId: purbachalSale.id, amount: "300000" }] }, accountant);
  await receive(sonargaon, on(2, 10), [d1], { tax: true, cheque: "771260" });
  const healthSurvey = await sell(health, on(4, 3), [["Site survey and design, 40 kW", "1", "job", "120000", "4500", true]], { days: 20 });
  await receive(health, on(4, 20), [healthSurvey], { tax: true, cheque: "530118" });

  // Staff: advances and expense claims.
  const rafiq = (await createEmployee(db, { companyId, name: "Rafiq Hasan", phone: "01711-000101", userId: pm.id }, accountant)).id;
  const sumon = (await createEmployee(db, { companyId, name: "Sumon Mia", phone: "01711-000102", userId: engineer.id }, accountant)).id;
  await createEmployee(db, { companyId, name: "Jamal Uddin (driver)", phone: "01711-000103" }, accountant);
  await approved(await moveAdvance(db, { companyId, employeeId: sumon, date: on(1, 8), amount: "25000", accountId: cash, direction: "GIVE" }, accountant));
  await approved(await moveAdvance(db, { companyId, employeeId: rafiq, date: on(2, 1), amount: "15000", accountId: bkash, direction: "GIVE" }, accountant));
  await approved(await moveAdvance(db, { companyId, employeeId: sumon, date: on(3, 15), amount: "5000", accountId: cash, direction: "RETURN" }, accountant));
  const claim = (date: string, amount: string, expense: string, description: string, projectId: string | null) =>
    submitClaim(db, { companyId, date, amount, expenseAccountId: account(expense), projectId, description, paidFrom: PAID_BY_EMPLOYEE }, engineer);
  const claims = [
    await claim(on(1, 15), "1850", "5500", "CNG and van to Tarabo site", prj1),
    await claim(on(1, 24), "3200", "5600", "Lunch for installation crew", prj1),
    await claim(on(2, 9), "4750", "5600", "MC4 connectors bought at Nawabpur", prj1),
    await claim(on(3, 11), "2400", "5500", "Rickshaw van, cable delivery", prj1),
    await claim(on(4, 6), "1650", "6500", "Bus fare, Savar survey", null),
  ];
  for (const c of claims.slice(0, 4)) {
    await decideClaim(db, c.id, companyId, { approve: true }, pm);
    if (c !== claims[3]) await decideClaim(db, c.id, companyId, { approve: true }, accountant);
  }
  await decideClaim(db, claims[4].id, companyId, { approve: false, reason: "Attach the bus tickets and submit again." }, accountant);
  await claim(on(5, 2), "2900", "5600", "Safety harness for roof work", prj2);
  await submitClaim(db, { companyId, date: on(4, 18), amount: "2200", expenseAccountId: account("5500"), projectId: prj3, description: "CNG to Uttara site", paidFrom: PAID_BY_EMPLOYEE }, pm);

  // Monthly running costs.
  for (let m = 0; m < 6; m++) {
    const last = m === 5;
    await voucher("PAYMENT", on(m, last ? 28 : 27), `Salaries for ${on(m, 1).slice(0, 7)}`, [
      { accountId: account("6100"), debit: "385000", narration: "Office and site staff" },
      { accountId: bank, credit: "385000" },
    ], last ? "SUBMITTED" : "POSTED");
    if (last) continue;
    await voucher("PAYMENT", on(m, 12), "Electricity, internet and water", [
      { accountId: account("6300"), debit: String(16500 + m * 700) },
      { accountId: cash, credit: String(16500 + m * 700) },
    ]);
    await voucher("JOURNAL", on(m, 28), "Monthly depreciation", [
      { accountId: account("6700"), debit: "58000" },
      { accountId: account("1590"), credit: "58000" },
    ]);
    await voucher("CONTRA", on(m, 3), "Cash withdrawn for site and office expenses", [
      { accountId: cash, debit: "120000" },
      { accountId: bank, credit: "120000" },
    ]);
    await voucher("PAYMENT", on(m, 10), "Term loan instalment", [
      { accountId: account("2510"), debit: "125000" },
      { accountId: bank, credit: "125000" },
    ]);
  }
  await voucher("PAYMENT", on(4, 14), "Facebook and newspaper advertising", [
    { accountId: account("6400"), debit: "38000" },
    { accountId: bkash, credit: "38000" },
  ]);
  await voucher("PAYMENT", on(5, 4), "Generator servicing", [
    { accountId: account("6800"), debit: "12500" },
    { accountId: cash, credit: "12500" },
  ], "DRAFT");
  await buy(mohona, "MES-2271", on(5, 3), [["Office stationery and toner", "1", "8600", "6990", false]], { days: 7 });

  // Recurring rent and O&M: the drafts are made; all but the latest are posted, and paid.
  await generateDueVouchers(db, companyId, today, accountant);
  const rentDrafts = await db.voucher.findMany({ where: { companyId, status: "DRAFT", reference: { startsWith: "Recurring: " } }, orderBy: { date: "asc" }, select: { id: true } });
  for (const draft of rentDrafts.slice(0, -1)) await postVoucher(db, draft.id, companyId, accountant);
  await generateDueInvoices(db, companyId, today, accountant);
  const omDrafts = await db.invoice.findMany({ where: { companyId, status: "DRAFT", recurringInvoiceId: { not: null } }, orderBy: { date: "asc" }, select: { id: true } });
  const omPosted: Sold[] = [];
  for (const draft of omDrafts.slice(0, -1)) omPosted.push(await posted(draft.id));
  for (const invoice of omPosted.slice(0, -1)) {
    const { date } = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { date: true } });
    const paid = addDays(fromDbDate(date), 9);
    await receive(bogura, paid > today ? today : paid, [invoice], { reference: "O&M" });
  }

  // Cheques: most clear a few days later; one bounces; recent ones are still waiting.
  const cheques = await db.cheque.findMany({ where: { companyId, status: "PENDING" }, orderBy: { chequeDate: "asc" } });
  for (const cheque of cheques) {
    const chequeDate = fromDbDate(cheque.chequeDate);
    const cleared = addDays(chequeDate, 3);
    if (cheque.chequeNo === "530118") {
      await bounceCheque(db, cheque.id, companyId, { date: cleared > today ? today : cleared, reason: "Signature differs; the hospital will issue a new cheque.", reverseVoucher: true }, accountant);
    } else if (cleared <= addDays(today, -10)) {
      await clearCheque(db, cheque.id, companyId, cleared, accountant);
    }
  }

  // The first three months are closed.
  for (let m = 0; m < 3; m++) {
    const period = await db.fiscalPeriod.findFirstOrThrow({ where: { companyId, startDate: toDbDate(on(m, 1)) } });
    await lockPeriod(db, period.id, companyId, admin);
  }

  // Left unpaid on purpose, for the payables due: the Padma structure and cable, the stationery.

  const [voucherCount, invoiceCount, billCount] = await Promise.all([
    db.voucher.count({ where: { companyId } }),
    db.invoice.count({ where: { companyId } }),
    db.bill.count({ where: { companyId } }),
  ]);
  return {
    goLive,
    users: DEMO_USERS.map((u) => ({ email: `${u.key}@${domain}`, name: u.name, role: u.role })),
    vouchers: voucherCount,
    invoices: invoiceCount,
    bills: billCount,
  };
}
