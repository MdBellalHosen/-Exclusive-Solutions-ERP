"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseVoucherPayload } from "@/lib/voucher-form";
import { createAccount, renameAccount, setAccountActive, setAccountCostHead } from "@/modules/ledger/accounts";
import { isLedgerError } from "@/modules/ledger/errors";
import { postOpeningBalances } from "@/modules/ledger/vouchers";

export type AccountActionState = { error?: string; message?: string } | undefined;

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

async function run(work: () => Promise<string>): Promise<AccountActionState> {
  let message: string;
  try {
    message = await work();
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/accounts");
  return { message };
}

export async function createAccountAction(
  _prev: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await requireUser();
  const isGroup = formData.get("isGroup") === "on";
  const flag = (name: string) => formData.get(name) === "on";
  return run(async () => {
    const code = field(formData, "code");
    const name = field(formData, "name");
    await createAccount(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        parentId: field(formData, "parentId"),
        code,
        name,
        isGroup,
        flags: {
          isCash: flag("isCash"),
          isBank: flag("isBank"),
          isMobileWallet: flag("isMobileWallet"),
          isReceivable: flag("isReceivable"),
          isPayable: flag("isPayable"),
          isTax: flag("isTax"),
        },
      },
      user,
    );
    return `Added ${code} ${name.trim()}.`;
  });
}

export async function renameAccountAction(
  _prev: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await requireUser();
  return run(async () => {
    await renameAccount(prisma, field(formData, "id"), DEFAULT_COMPANY_ID, field(formData, "name"), user);
    return "Renamed.";
  });
}

export async function setAccountActiveAction(
  _prev: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await requireUser();
  const active = formData.get("active") === "true";
  return run(async () => {
    await setAccountActive(prisma, field(formData, "id"), DEFAULT_COMPANY_ID, active, user);
    return active ? "Reactivated." : "Deactivated.";
  });
}

export async function postOpeningBalancesAction(
  _prev: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await requireUser();
  const parsed = parseVoucherPayload(formData.get("payload"));
  if (!parsed.ok) return { error: parsed.error };

  let voucherId: string;
  try {
    ({ id: voucherId } = await postOpeningBalances(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, date: parsed.value.date, lines: parsed.value.lines },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/accounts");
  revalidatePath("/vouchers");
  redirect(`/vouchers/${voucherId}`);
}

export async function setCostHeadAction(_prev: AccountActionState, formData: FormData): Promise<AccountActionState> {
  const user = await requireUser();
  return run(async () => {
    await setAccountCostHead(prisma, field(formData, "id"), DEFAULT_COMPANY_ID, field(formData, "costHead") || null, user);
    return "Saved.";
  });
}
