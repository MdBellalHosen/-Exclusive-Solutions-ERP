import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import {
  createProject,
  getProject,
  invoiceMilestone,
  projectBilling,
  setMilestones,
  updateProject,
  type ProjectInput,
} from "../../src/modules/projects/projects.ts";
import { cancelInvoice, getInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode, message?: RegExp) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof LedgerError, `expected a LedgerError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    if (message) assert.match(error.message, message);
    return true;
  });
}

const SPLIT = [
  { name: "Advance", trigger: "ADVANCE", percent: "30" },
  { name: "On delivery", trigger: "DELIVERY", percent: "50" },
  { name: "On commissioning", trigger: "COMMISSIONING", percent: "15" },
  { name: "Final 5%", trigger: "RETENTION", percent: "5" },
];

async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "Karnaphuli Textiles", customerType: "INDUSTRIAL" },
    c.accountant,
  );
  const base: ProjectInput = {
    companyId: c.companyId,
    code: "prj-2026-014",
    name: "1.2 MW rooftop, Chattogram",
    customerId,
    type: "ROOFTOP",
    status: "RUNNING",
    capacityKw: "1200",
    contractValue: "12500000",
    retentionPercent: "5",
    defectLiabilityMonths: "12",
    commissioningDate: "2027-03-15",
  };
  const { id: projectId } = await createProject(db, base, c.accountant);
  await setMilestones(db, projectId, c.companyId, SPLIT, c.accountant);
  const milestones = async () => (await getProject(db, c.companyId, projectId))!.milestones;
  return { ...c, customerId, projectId, base, milestones };
}

describe("projects and milestone billing", () => {
  test("a contract is split into milestones; codes are unique and the split cannot pass 100%", async () => {
    const c = await setup();
    const project = await getProject(db, c.companyId, c.projectId);
    assert.equal(project?.code, "PRJ-2026-014");
    assert.deepEqual(
      project?.milestones.map((m) => [m.sortOrder, m.name, m.amount.toString()]),
      [
        [1, "Advance", "3750000"],
        [2, "On delivery", "6250000"],
        [3, "On commissioning", "1875000"],
        [4, "Final 5%", "625000"],
      ],
    );

    await rejectsWith(createProject(db, { ...c.base, name: "Another" }, c.accountant), "INVALID_INPUT", /already used/);
    await rejectsWith(
      setMilestones(db, c.projectId, c.companyId, [...SPLIT, { name: "Extra", trigger: "OTHER", percent: "1" }], c.accountant),
      "INVALID_INPUT",
      /add up to 101%/,
    );
    // Accounts assistants set projects up; project managers and auditors only read them.
    assert.ok((await createProject(db, { ...c.base, code: "PRJ-2" }, c.assistant)).id);
    await rejectsWith(createProject(db, { ...c.base, code: "PRJ-4" }, c.auditor), "NOT_ALLOWED");
    const manager = { id: c.auditor.id, roles: ["PROJECT_MANAGER" as const] };
    await rejectsWith(createProject(db, { ...c.base, code: "PRJ-3" }, manager), "NOT_ALLOWED");
  });

  test("a milestone raises a draft invoice with the project's retention, once", async () => {
    const c = await setup();
    const [advance, , , final] = await c.milestones();

    const { id } = await invoiceMilestone(db, advance.id, c.companyId, "2026-12-10", c.assistant);
    const draft = await getInvoice(db, c.companyId, id);
    assert.equal(draft?.status, "DRAFT");
    assert.equal(draft?.projectId, c.projectId);
    assert.equal(draft?.milestoneId, advance.id);
    assert.equal(draft?.lines.length, 1);
    assert.equal(draft?.lines[0].unitPrice.toString(), "3750000");
    assert.equal(draft?.lines[0].vatRate?.code, "VAT-STD");
    assert.equal(draft?.subtotal.toString(), "3750000");
    assert.equal(draft?.total.toString(), "4312500"); // with 15% VAT
    assert.equal(draft?.retentionAmount.toString(), "215625"); // 5% of the total

    await rejectsWith(invoiceMilestone(db, advance.id, c.companyId, "2026-12-10", c.assistant), "INVALID_STATUS", /already on/);

    // The final milestone bills the retained part separately, so nothing is held back on it.
    const { id: finalId } = await invoiceMilestone(db, final.id, c.companyId, "2026-12-10", c.assistant);
    assert.equal((await getInvoice(db, c.companyId, finalId))?.retentionAmount.toString(), "0");

    // Cancelling a draft lets go of the milestone.
    await cancelInvoice(db, finalId, c.companyId, c.assistant);
    const again = await invoiceMilestone(db, final.id, c.companyId, "2026-12-11", c.assistant);
    assert.ok(again.id);
  });

  test("billed against contract; billed milestones keep their percent and amount", async () => {
    const c = await setup();
    const [advance] = await c.milestones();
    const { id } = await invoiceMilestone(db, advance.id, c.companyId, "2026-12-10", c.assistant);
    await postInvoice(db, id, c.companyId, c.accountant);

    const billing = await projectBilling(db, c.companyId, c.projectId);
    assert.equal(billing.billed, "3750000.00");
    assert.equal(billing.billedPercent, "30");
    assert.equal(billing.unbilled, "8750000.00");
    assert.equal(billing.retention, "215625.00");

    const current = await c.milestones();
    const rows = current.map((m) => ({ id: m.id, name: m.name, trigger: m.trigger, percent: m.percent.toString() }));
    await rejectsWith(
      setMilestones(db, c.projectId, c.companyId, [{ ...rows[0], percent: "25" }, ...rows.slice(1)], c.accountant),
      "INVALID_INPUT",
      /already billed/,
    );
    await rejectsWith(setMilestones(db, c.projectId, c.companyId, rows.slice(1), c.accountant), "INVALID_INPUT", /cannot be removed/);

    // A variation raises the contract value: only milestones not yet billed are recalculated.
    await updateProject(db, c.projectId, { ...c.base, contractValue: "13000000" }, c.accountant);
    assert.deepEqual(
      (await c.milestones()).map((m) => m.amount.toString()),
      ["3750000", "6500000", "1950000", "800000"],
    );

    // The customer cannot change once the project is billed.
    const { id: other } = await createCustomer(db, { companyId: c.companyId, name: "Other", customerType: "COMMERCIAL" }, c.accountant);
    await rejectsWith(updateProject(db, c.projectId, { ...c.base, customerId: other }, c.accountant), "INVALID_INPUT", /customer cannot change/);
  });

  test("a closed project cannot be billed", async () => {
    const c = await setup();
    await updateProject(db, c.projectId, { ...c.base, status: "CLOSED" }, c.accountant);
    const [advance] = await c.milestones();
    await rejectsWith(invoiceMilestone(db, advance.id, c.companyId, "2026-12-10", c.accountant), "INVALID_STATUS", /closed/);
    assert.ok((await getProject(db, c.companyId, c.projectId))?.closedAt);
  });
});
