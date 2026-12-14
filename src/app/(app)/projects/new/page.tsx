import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { requirePermission } from "@/lib/session";
import { projectFormOptions } from "../form-options";
import { ProjectForm } from "../project-form";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  await requirePermission("documents.draft");
  const { customer } = await searchParams;
  const options = await projectFormOptions(DEFAULT_COMPANY_ID);
  const customerId = options.customers.some((c) => c.id === customer) ? (customer as string) : "";

  return (
    <div className="space-y-6">
      <header>
        <Link href="/projects" className="text-sm text-slate-600 underline">
          ← Projects
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New project</h1>
        <p className="mt-1 text-sm text-slate-600">
          Add the contract first; you split it into milestones on the next page.
        </p>
      </header>
      <ProjectForm
        canEdit
        customers={options.customers}
        managers={options.managers}
        initial={{
          code: "",
          name: "",
          customerId,
          type: "ROOFTOP",
          status: "PLANNED",
          capacityKw: "",
          capacityKwh: "",
          district: "",
          siteAddress: "",
          contractValue: "",
          retentionPercent: "",
          defectLiabilityMonths: "",
          startDate: "",
          commissioningDate: "",
          managerId: "",
          notes: "",
        }}
      />
    </div>
  );
}
