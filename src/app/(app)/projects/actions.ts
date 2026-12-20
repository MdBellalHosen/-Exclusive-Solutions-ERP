"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { setProjectBudget } from "@/modules/projects/costing";
import {
  createProject,
  invoiceMilestone,
  setMilestones,
  setProgress,
  updateProject,
  type MilestoneInput,
  type ProjectInput,
} from "@/modules/projects/projects";

export type ProjectActionState = { error?: string; message?: string } | undefined;

function readForm(formData: FormData): ProjectInput {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    companyId: DEFAULT_COMPANY_ID,
    code: text("code"),
    name: text("name"),
    customerId: text("customerId"),
    type: text("type"),
    status: text("status"),
    capacityKw: text("capacityKw"),
    capacityKwh: text("capacityKwh"),
    district: text("district"),
    siteAddress: text("siteAddress"),
    contractValue: text("contractValue"),
    retentionPercent: text("retentionPercent"),
    defectLiabilityMonths: text("defectLiabilityMonths"),
    startDate: text("startDate"),
    commissioningDate: text("commissioningDate"),
    managerId: text("managerId"),
    notes: text("notes"),
  };
}

export async function saveProjectAction(_prev: ProjectActionState, formData: FormData): Promise<ProjectActionState> {
  const user = await requireUser();
  const existingId = String(formData.get("id") ?? "");
  let id = existingId;
  try {
    if (existingId) await updateProject(prisma, existingId, readForm(formData), user);
    else ({ id } = await createProject(prisma, readForm(formData), user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/projects");
  if (!existingId) redirect(`/projects/${id}`);
  revalidatePath(`/projects/${id}`);
  return { message: "Saved." };
}

export async function saveProgressAction(_prev: ProjectActionState, formData: FormData): Promise<ProjectActionState> {
  const user = await requireUser();
  const projectId = String(formData.get("projectId") ?? "");
  try {
    await setProgress(prisma, projectId, DEFAULT_COMPANY_ID, String(formData.get("progress") ?? ""), user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  revalidatePath("/");
  return { message: "Progress saved." };
}

function parseMilestones(raw: string): MilestoneInput[] | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return null;
    return value.map((row) => {
      const r = (row ?? {}) as Record<string, unknown>;
      const text = (key: string) => (typeof r[key] === "string" ? (r[key] as string) : "");
      return { id: text("id") || null, name: text("name"), trigger: text("trigger"), percent: text("percent"), dueDate: text("dueDate") };
    });
  } catch {
    return null;
  }
}

export async function saveMilestonesAction(_prev: ProjectActionState, formData: FormData): Promise<ProjectActionState> {
  const user = await requireUser();
  const projectId = String(formData.get("projectId") ?? "");
  const milestones = parseMilestones(String(formData.get("milestones") ?? ""));
  if (!milestones) return { error: "The milestones could not be read. Reload the page and try again." };
  try {
    await setMilestones(prisma, projectId, DEFAULT_COMPANY_ID, milestones, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/projects/${projectId}`);
  return { message: "Milestones saved." };
}

export async function invoiceMilestoneAction(_prev: ProjectActionState, formData: FormData): Promise<ProjectActionState> {
  const user = await requireUser();
  const milestoneId = String(formData.get("milestoneId") ?? "");
  const projectId = String(formData.get("projectId") ?? "");
  let invoiceId: string;
  try {
    ({ id: invoiceId } = await invoiceMilestone(prisma, milestoneId, DEFAULT_COMPANY_ID, toBusinessDate(), user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/invoices");
  redirect(`/invoices/${invoiceId}`);
}

export async function saveBudgetAction(_prev: ProjectActionState, formData: FormData): Promise<ProjectActionState> {
  const user = await requireUser();
  const projectId = String(formData.get("projectId") ?? "");
  const budgets: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("budget.")) budgets[key.slice("budget.".length)] = String(value);
  }
  try {
    await setProjectBudget(prisma, { companyId: DEFAULT_COMPANY_ID, projectId, budgets }, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return { message: "Budget saved." };
}
