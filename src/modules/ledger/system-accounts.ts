/**
 * Accounts that documents post to automatically, by their code in the default chart.
 * Codes cannot be changed in the app (names can), so these stay stable.
 */
import { LedgerError } from "./errors.ts";
import type { Tx } from "./types.ts";

export const SYSTEM_ACCOUNT_CODES = {
  receivable: "1210",
  retention: "1220",
  vdsClaimable: "1420",
  aitClaimable: "1430",
  customerAdvances: "2110",
  outputVat: "2210",
  payable: "2100",
  inputVat: "1410",
  supplierAdvances: "1310",
  lcMargin: "1320",
  vdsPayable: "2220",
  tdsPayable: "2230",
  fxGain: "4910",
  fxLoss: "6910",
  bankCharges: "6600",
  staffAdvances: "1230",
  openingClearing: "3900",
} as const;

export type SystemAccount = keyof typeof SYSTEM_ACCOUNT_CODES;

/** Looks up the system accounts a document needs; refuses if one is missing or inactive. */
export async function systemAccounts<K extends SystemAccount>(
  tx: Tx,
  companyId: string,
  keys: readonly K[],
  purpose: string,
): Promise<Record<K, string>> {
  const codes = keys.map((key) => SYSTEM_ACCOUNT_CODES[key]);
  const accounts = await tx.account.findMany({
    where: { companyId, code: { in: codes } },
    select: { id: true, code: true, name: true, active: true, isGroup: true },
  });
  const byCode = new Map(accounts.map((account) => [account.code, account]));

  const result = {} as Record<K, string>;
  for (const key of keys) {
    const code = SYSTEM_ACCOUNT_CODES[key];
    const account = byCode.get(code);
    if (!account || !account.active || account.isGroup) {
      throw new LedgerError(
        "INVALID_ACCOUNT",
        `Account ${code} is missing or inactive, and ${purpose} need it. An Admin can reactivate it in the chart of accounts.`,
      );
    }
    result[key] = account.id;
  }
  return result;
}
