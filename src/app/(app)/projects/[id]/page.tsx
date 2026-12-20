import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { PROJECT_STATUS_LABELS } from "@/lib/labels";
import { formatPercent, parsePercent } from "@/lib/milestones";
import { formatTaka, toPaisa } from "@/lib/money";
import { can, projectAccess } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { budgetFormValues, projectPnl } from "@/modules/projects/costing";
import { getProject, projectBilling, projectDates } from "@/modules/projects/projects";
import { projectFormOptions } from "../form-options";
import { BudgetForm } from "./budget-form";
import { ProjectPnl } from "./project-pnl";
import { MilestonesEditor, type MilestoneRow } from "../milestones-editor";
import { ProjectForm } from "../project-form";
import { AdminPurge } from "@/components/admin-controls";
import { ProgressBar, ProjectPhoto } from "@/components/figures";
import { getT } from "@/lib/i18n-server";
import { projectProgress } from "@/lib/project-costing";
import { ProgressForm } from "./progress-form";

export const metadata: Metadata = { title: "Project" };

const plain = (value: { toString(): string } | null) => (value === null ? "" : String(Number(value.toString())));

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const access = projectAccess(user.roles);
  if (access === "none") redirect("/?denied=1");
  const { id } = await params;
  const project = await getProject(prisma, DEFAULT_COMPANY_ID, id);
  if (!project || (access === "own" && project.managerId !== user.id)) notFound();

  const { t } = await getT();
  const progress = projectProgress(project);
  const canEdit = can(user.roles, "documents.draft");
  const canSetProgress = (canEdit || project.managerId === user.id) && (project.status === "PLANNED" || project.status === "RUNNING");
  const [billing, pnl, budgets, options] = await Promise.all([
    projectBilling(prisma, DEFAULT_COMPANY_ID, project.id),
    projectPnl(prisma, DEFAULT_COMPANY_ID, project.id, { today: toBusinessDate() }),
    prisma.projectBudget.findMany({ where: { projectId: project.id } }),
    canEdit
      ? projectFormOptions(DEFAULT_COMPANY_ID, { customerId: project.customerId, managerId: project.managerId })
      : Promise.resolve({
          customers: project.customer ? [{ id: project.customer.id, label: project.customer.name }] : [],
          managers: project.manager ? [{ id: project.manager.id, label: project.manager.name }] : [],
        }),
  ]);
  const { retentionDue } = projectDates(project);

  const milestones: MilestoneRow[] = project.milestones.map((m) => ({
    id: m.id,
    name: m.name,
    trigger: m.trigger,
    percent: formatPercent(parsePercent(m.percent.toString())),
    dueDate: m.dueDate ? fromDbDate(m.dueDate) : "",
    amount: m.amount.toString(),
    invoice: m.invoice ? { id: m.invoice.id, number: m.invoice.number, status: m.invoice.status } : null,
  }));
  const closed = project.status === "CLOSED" || project.status === "CANCELLED";
  const canBill = Boolean(project.customerId) && toPaisa(project.contractValue.toString()) > 0n && !closed;

  const cards = [
    { label: "Contract value", value: formatTaka(billing.contractValue), note: "Before VAT" },
    {
      label: "Billed",
      value: formatTaka(billing.billed),
      note: billing.billedPercent ? `${billing.billedPercent}% of the contract, before VAT` : "Posted invoices, before VAT",
    },
    { label: "Not billed yet", value: formatTaka(billing.unbilled), note: "Contract value less billed" },
    {
      label: "Retention held",
      value: formatTaka(billing.retention),
      note: retentionDue ? `Falls due ${formatDate(retentionDue)}` : "Due date needs commissioning date and defect liability",
    },
  ];

  return (
    <div className="space-y-6">
      <header className="anim-rise relative overflow-hidden rounded-3xl bg-brand-900 text-white shadow-lift">
        <ProjectPhoto type={project.type} className="anim-drift" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-brand-900/95 via-brand-900/80 to-brand-900/35" />
        <div className="relative p-6 sm:p-8">
          <Link href="/projects" className="text-sm text-white/90 underline">
            ← {t("Projects")}
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
            {project.code} {project.name}
          </h1>
          <p className="mt-1 text-sm text-white/90">
            {t(PROJECT_STATUS_LABELS[project.status])}
            {project.customer && (
              <>
                {" · "}
                {access === "all" ? (
                  <Link href={`/customers/${project.customer.id}`} className="underline">
                    {project.customer.name}
                  </Link>
                ) : (
                  project.customer.name
                )}
              </>
            )}
          </p>
          {project.status !== "CANCELLED" && (
            <div className="mt-6 max-w-md">
              <p className="mb-2 flex items-baseline justify-between text-sm">
                {t("Work done")} <span className="text-2xl font-bold tabular-nums">{progress}%</span>
              </p>
              <ProgressBar percent={progress} label={t("Work done")} />
            </div>
          )}
        </div>
      </header>

      {canSetProgress && <ProgressForm key={project.progressPercent} projectId={project.id} value={project.progressPercent} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{card.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{card.value}</p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </div>

      <ProjectPnl pnl={pnl} />
      {canEdit && !closed && <BudgetForm key={JSON.stringify(budgetFormValues(budgets))} projectId={project.id} values={budgetFormValues(budgets)} />}
      {closed && (
        <p className="rounded-md bg-slate-100 px-4 py-2 text-sm text-slate-700">
          This project is {project.status === "CLOSED" ? "closed" : "cancelled"}: no more income or costs can be posted to it. The customer
          can still pay what they owe, retention included, and its suppliers can still be paid.
        </p>
      )}

      <MilestonesEditor
        key={JSON.stringify(milestones)}
        projectId={project.id}
        initial={milestones}
        canEdit={canEdit && !closed}
        canBill={canBill}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Project details</h2>
        <ProjectForm
          canEdit={canEdit}
          customers={options.customers}
          managers={options.managers}
          initial={{
            id: project.id,
            code: project.code,
            name: project.name,
            customerId: project.customerId ?? "",
            type: project.type,
            status: project.status,
            capacityKw: plain(project.capacityKw),
            capacityKwh: plain(project.capacityKwh),
            district: project.district ?? "",
            siteAddress: project.siteAddress ?? "",
            contractValue: project.contractValue.toString(),
            retentionPercent: project.retentionPercent ? formatPercent(parsePercent(project.retentionPercent.toString())) : "",
            defectLiabilityMonths: project.defectLiabilityMonths?.toString() ?? "",
            startDate: project.startDate ? fromDbDate(project.startDate) : "",
            commissioningDate: project.commissioningDate ? fromDbDate(project.commissioningDate) : "",
            managerId: project.managerId ?? "",
            notes: project.notes ?? "",
          }}
        />
      </section>
      {user.roles.includes("ADMIN") && <AdminPurge kind="project" id={project.id} label={`project ${project.code} ${project.name}`} />}
    </div>
  );
}
