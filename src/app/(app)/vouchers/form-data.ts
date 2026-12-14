import { prisma } from "@/lib/db";
import { postingAccounts, partyOptions, projectOptions } from "@/modules/ledger/queries";
import type { AccountOption, Option } from "./voucher-form";

/** Choices for the voucher form's account, party and project lists. */
export async function loadVoucherFormOptions(companyId: string): Promise<{
  accounts: AccountOption[];
  parties: Option[];
  projects: Option[];
}> {
  const [accounts, parties, projects] = await Promise.all([
    postingAccounts(prisma, companyId),
    partyOptions(prisma, companyId),
    projectOptions(prisma, companyId),
  ]);
  return {
    accounts,
    parties: parties.map((party) => ({ id: party.id, label: party.name })),
    projects: projects.map((project) => ({ id: project.id, label: `${project.code} ${project.name}` })),
  };
}
