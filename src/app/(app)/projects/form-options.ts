import { prisma } from "@/lib/db";
import type { Option } from "./project-form";

/** Customers and possible project managers for the project form. */
export async function projectFormOptions(companyId: string, keep: { customerId?: string | null; managerId?: string | null } = {}) {
  const [customers, users] = await Promise.all([
    prisma.party.findMany({
      where: { companyId, isCustomer: true, OR: [{ active: true }, ...(keep.customerId ? [{ id: keep.customerId }] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: {
        roles: { some: { companyId } },
        OR: [{ active: true }, ...(keep.managerId ? [{ id: keep.managerId }] : [])],
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true, roles: { where: { companyId }, select: { role: true } } },
    }),
  ]);
  const customerOptions: Option[] = customers.map((c) => ({ id: c.id, label: c.name }));
  const managerOptions: Option[] = users.map((u) => ({
    id: u.id,
    label: u.roles.some((r) => r.role === "PROJECT_MANAGER") ? `${u.name} (project manager)` : u.name,
  }));
  return { customers: customerOptions, managers: managerOptions };
}
