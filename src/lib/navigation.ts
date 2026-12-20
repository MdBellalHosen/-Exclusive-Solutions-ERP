import { can, canViewVouchers, projectAccess, type RoleName } from "./permissions.ts";

/** Sidebar headings, in the order they appear. */
export const NAV_GROUPS = ["Business", "Sales", "Purchases", "Staff", "Cash and bank", "Books", "Setup"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export type NavItem = {
  label: string;
  href: string;
  /** Heading the link sits under in the sidebar; the dashboard has none. */
  group?: NavGroup;
  /** Delivery stage from the PRD plan. */
  stage: string;
  /** False until the module's pages are built. */
  available: boolean;
  /** Who sees the link; everyone when left out. Pages check permissions again on the server. */
  show?: (roles: readonly RoleName[]) => boolean;
};

const booksReaders = (roles: readonly RoleName[]) => canViewVouchers(roles);

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/", stage: "Week 1", available: true },
  { label: "Accounts", group: "Business", href: "/accounts", stage: "Redesign", available: true, show: booksReaders },
  { label: "Inventory", group: "Business", href: "/inventory", stage: "Phase 2", available: true, show: booksReaders },
  { label: "Vouchers", group: "Books", href: "/vouchers", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Customers", group: "Sales", href: "/customers", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Invoices", group: "Sales", href: "/invoices", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Receipts", group: "Sales", href: "/receipts", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Credit notes", group: "Sales", href: "/credit-notes", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Aging & retention", group: "Sales", href: "/receivables", stage: "Weeks 4–5", available: true, show: booksReaders },
  {
    label: "Projects", group: "Business",
    href: "/projects",
    stage: "Weeks 4–5",
    available: true,
    show: (roles) => projectAccess(roles) !== "none",
  },
  { label: "Suppliers", group: "Purchases", href: "/suppliers", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Bills", group: "Purchases", href: "/bills", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Supplier payments", group: "Purchases", href: "/payments", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Debit notes", group: "Purchases", href: "/debit-notes", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Payables aging", group: "Purchases", href: "/payables", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Cash & bank", group: "Cash and bank", href: "/banking", stage: "Week 8", available: true, show: booksReaders },
  { label: "Cheques", group: "Cash and bank", href: "/cheques", stage: "Week 8", available: true, show: booksReaders },
  {
    label: "Expenses", group: "Staff",
    href: "/expenses",
    stage: "Week 8",
    available: true,
    show: (roles) => can(roles, "expenses.submit") || canViewVouchers(roles),
  },
  { label: "Employees", group: "Staff", href: "/employees", stage: "Week 8", available: true, show: booksReaders },
  { label: "VAT & tax", group: "Books", href: "/tax", stage: "Weeks 9–10", available: true, show: booksReaders },
  { label: "Reports", group: "Books", href: "/reports", stage: "Weeks 9–10", available: true, show: booksReaders },
  { label: "Go-live", group: "Setup", href: "/go-live", stage: "Weeks 11–12", available: true, show: booksReaders },
  {
    label: "Opening balances", group: "Setup",
    href: "/settings/opening-balances",
    stage: "Weeks 11–12",
    available: true,
    show: (roles) => can(roles, "documents.post"),
  },
  {
    label: "Import", group: "Setup",
    href: "/settings/import",
    stage: "Weeks 11–12",
    available: true,
    show: (roles) => can(roles, "documents.draft"),
  },
  { label: "Chart of accounts", group: "Books", href: "/settings/accounts", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Periods", group: "Books", href: "/settings/periods", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Tax rates", group: "Setup", href: "/settings/tax-rates", stage: "Weeks 6–7", available: true, show: booksReaders },
  {
    label: "Users & roles", group: "Setup",
    href: "/settings/users",
    stage: "Weeks 2–3",
    available: true,
    show: (roles) => can(roles, "users.manage"),
  },
  {
    label: "Company details", group: "Setup",
    href: "/settings/company",
    stage: "Weeks 4–5",
    available: true,
    show: (roles) => can(roles, "settings.manage"),
  },
  { label: "Audit trail", group: "Setup", href: "/settings/audit", stage: "Weeks 13–16", available: true, show: (roles) => can(roles, "audit.view") },
  { label: "Books health", group: "Setup", href: "/settings/books-health", stage: "Weeks 13–16", available: true, show: (roles) => can(roles, "audit.view") },
  { label: "Clear all entries", group: "Setup", href: "/settings/clear-data", stage: "Admin", available: true, show: (roles) => roles.includes("ADMIN") },
  { label: "Security", group: "Setup", href: "/settings/security", stage: "Week 1", available: true },
];

/** True when `href` is the current page or one of its sub-pages. */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The links a user with these roles sees in the sidebar. */
export function navItemsFor(roles: readonly RoleName[]): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.show || item.show(roles));
}

/** The links a user sees, under their sidebar headings; the ungrouped dashboard comes first. */
export function navSectionsFor(roles: readonly RoleName[]): { group: NavGroup | null; items: NavItem[] }[] {
  const items = navItemsFor(roles).filter((item) => item.available);
  const sections: { group: NavGroup | null; items: NavItem[] }[] = [{ group: null, items: items.filter((item) => !item.group) }];
  for (const group of NAV_GROUPS) {
    const inGroup = items.filter((item) => item.group === group);
    if (inGroup.length > 0) sections.push({ group, items: inGroup });
  }
  return sections.filter((section) => section.items.length > 0);
}
