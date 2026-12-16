/**
 * Default chart of accounts for a Bangladesh solar EPC company (PRD COA-2).
 * Groups organise the tree; leaf accounts take postings. The seed script loads it;
 * admins can rename, add or deactivate accounts later.
 */

/** Matches the AccountType enum in prisma/schema.prisma. */
export type AccountTypeName = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";

export type AccountFlag = "isCash" | "isBank" | "isMobileWallet" | "isReceivable" | "isPayable" | "isTax";

/** Matches the CostHead enum; see src/lib/project-costing.ts. */
export type CostHeadName = "EQUIPMENT" | "STRUCTURE" | "CABLING" | "LABOUR" | "TRANSPORT" | "OTHER";

export type AccountNode = {
  code: string;
  name: string;
  flags?: AccountFlag[];
  /** For a cost account: the project budget head it counts against. */
  costHead?: CostHeadName;
  children?: AccountNode[];
};

export type RootAccountGroup = AccountNode & { type: AccountTypeName };

export const DEFAULT_CHART_OF_ACCOUNTS: RootAccountGroup[] = [
  {
    code: "1000",
    name: "Current assets",
    type: "ASSET",
    children: [
      {
        code: "1100",
        name: "Cash and bank",
        children: [
          { code: "1110", name: "Cash in hand", flags: ["isCash"] },
          { code: "1120", name: "Petty cash", flags: ["isCash"] },
          { code: "1130", name: "Bank account (main)", flags: ["isBank"] },
          { code: "1140", name: "bKash", flags: ["isMobileWallet"] },
          { code: "1150", name: "Nagad", flags: ["isMobileWallet"] },
        ],
      },
      {
        code: "1200",
        name: "Receivables",
        children: [
          { code: "1210", name: "Accounts receivable", flags: ["isReceivable"] },
          { code: "1220", name: "Retention receivable", flags: ["isReceivable"] },
          { code: "1230", name: "Staff advances" },
        ],
      },
      {
        code: "1300",
        name: "Advances and deposits",
        children: [
          { code: "1310", name: "Advances to suppliers" },
          { code: "1320", name: "LC margin" },
          { code: "1330", name: "Security deposits" },
        ],
      },
      {
        code: "1400",
        name: "Tax receivable",
        children: [
          { code: "1410", name: "Input VAT", flags: ["isTax"] },
          { code: "1420", name: "VDS deducted by customers", flags: ["isTax"] },
          { code: "1430", name: "AIT deducted by customers", flags: ["isTax"] },
          { code: "1440", name: "Advance income tax paid", flags: ["isTax"] },
        ],
      },
    ],
  },
  {
    code: "1500",
    name: "Fixed assets",
    type: "ASSET",
    children: [
      { code: "1510", name: "Vehicles" },
      { code: "1520", name: "Tools and testing equipment" },
      { code: "1530", name: "Office equipment and furniture" },
      { code: "1590", name: "Accumulated depreciation" },
    ],
  },
  {
    code: "2000",
    name: "Current liabilities",
    type: "LIABILITY",
    children: [
      { code: "2100", name: "Accounts payable", flags: ["isPayable"] },
      { code: "2110", name: "Customer advances" },
      {
        code: "2200",
        name: "Tax payable",
        children: [
          { code: "2210", name: "Output VAT", flags: ["isTax"] },
          { code: "2220", name: "VDS payable", flags: ["isTax"] },
          { code: "2230", name: "TDS payable", flags: ["isTax"] },
        ],
      },
      { code: "2300", name: "Salaries payable" },
      { code: "2400", name: "Accrued expenses" },
    ],
  },
  {
    code: "2500",
    name: "Long-term liabilities",
    type: "LIABILITY",
    children: [{ code: "2510", name: "Bank loans" }],
  },
  {
    code: "3000",
    name: "Equity",
    type: "EQUITY",
    children: [
      { code: "3100", name: "Share capital" },
      { code: "3200", name: "Retained earnings" },
      { code: "3300", name: "Directors' current account" },
      { code: "3900", name: "Opening balances clearing" },
    ],
  },
  {
    code: "4000",
    name: "Income",
    type: "INCOME",
    children: [
      { code: "4100", name: "EPC project revenue" },
      { code: "4200", name: "Package sales" },
      { code: "4300", name: "Product sales" },
      { code: "4400", name: "O&M income" },
      { code: "4500", name: "Consultancy income" },
      { code: "4900", name: "Other income" },
      { code: "4910", name: "Foreign exchange gain" },
    ],
  },
  {
    code: "5000",
    name: "Direct costs",
    type: "EXPENSE",
    children: [
      { code: "5100", name: "Equipment cost", costHead: "EQUIPMENT" },
      { code: "5150", name: "Mounting structure", costHead: "STRUCTURE" },
      { code: "5160", name: "Cables and electrical accessories", costHead: "CABLING" },
      { code: "5200", name: "Import costs (freight, duty, C&F)", costHead: "EQUIPMENT" },
      { code: "5300", name: "Installation labour", costHead: "LABOUR" },
      { code: "5400", name: "Subcontractors", costHead: "LABOUR" },
      { code: "5500", name: "Transport to site", costHead: "TRANSPORT" },
      { code: "5600", name: "Site expenses", costHead: "OTHER" },
    ],
  },
  {
    code: "6000",
    name: "Operating expenses",
    type: "EXPENSE",
    children: [
      { code: "6100", name: "Salaries and allowances" },
      { code: "6200", name: "Office rent" },
      { code: "6300", name: "Utilities" },
      { code: "6400", name: "Marketing" },
      { code: "6500", name: "Travel and conveyance" },
      { code: "6600", name: "Bank and wallet charges" },
      { code: "6700", name: "Depreciation" },
      { code: "6800", name: "Repairs and maintenance" },
      { code: "6910", name: "Foreign exchange loss" },
      { code: "6990", name: "Miscellaneous expenses" },
    ],
  },
];

export type FlatAccount = {
  code: string;
  name: string;
  type: AccountTypeName;
  parentCode: string | null;
  isGroup: boolean;
  flags: AccountFlag[];
  costHead: CostHeadName | null;
};

/** The tree as a flat list, parents before children. */
export function flattenChart(roots: readonly RootAccountGroup[] = DEFAULT_CHART_OF_ACCOUNTS): FlatAccount[] {
  const out: FlatAccount[] = [];
  const walk = (node: AccountNode, type: AccountTypeName, parentCode: string | null) => {
    out.push({
      code: node.code,
      name: node.name,
      type,
      parentCode,
      isGroup: Boolean(node.children?.length),
      flags: node.flags ?? [],
      costHead: node.costHead ?? null,
    });
    for (const child of node.children ?? []) walk(child, type, node.code);
  };
  for (const root of roots) walk(root, root.type, null);
  return out;
}
