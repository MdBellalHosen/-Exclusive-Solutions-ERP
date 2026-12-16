import { can, canViewVouchers, projectAccess, type RoleName } from "./permissions.ts";

export type NavItem = {
  label: string;
  href: string;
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
  { label: "Vouchers", href: "/vouchers", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Customers", href: "/customers", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Invoices", href: "/invoices", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Receipts", href: "/receipts", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Credit notes", href: "/credit-notes", stage: "Weeks 4–5", available: true, show: booksReaders },
  { label: "Aging & retention", href: "/receivables", stage: "Weeks 4–5", available: true, show: booksReaders },
  {
    label: "Projects",
    href: "/projects",
    stage: "Weeks 4–5",
    available: true,
    show: (roles) => projectAccess(roles) !== "none",
  },
  { label: "Suppliers", href: "/suppliers", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Bills", href: "/bills", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Supplier payments", href: "/payments", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Debit notes", href: "/debit-notes", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Payables aging", href: "/payables", stage: "Weeks 6–7", available: true, show: booksReaders },
  { label: "Cash & bank", href: "/banking", stage: "Week 8", available: true, show: booksReaders },
  { label: "Cheques", href: "/cheques", stage: "Week 8", available: true, show: booksReaders },
  {
    label: "Expenses",
    href: "/expenses",
    stage: "Week 8",
    available: true,
    show: (roles) => can(roles, "expenses.submit") || canViewVouchers(roles),
  },
  { label: "Employees", href: "/employees", stage: "Week 8", available: true, show: booksReaders },
  { label: "VAT & tax", href: "/tax", stage: "Weeks 9–10", available: true, show: booksReaders },
  { label: "Reports", href: "/reports", stage: "Weeks 9–10", available: true, show: booksReaders },
  { label: "Go-live", href: "/go-live", stage: "Weeks 11–12", available: true, show: booksReaders },
  {
    label: "Opening balances",
    href: "/settings/opening-balances",
    stage: "Weeks 11–12",
    available: true,
    show: (roles) => can(roles, "documents.post"),
  },
  {
    label: "Import",
    href: "/settings/import",
    stage: "Weeks 11–12",
    available: true,
    show: (roles) => can(roles, "documents.draft"),
  },
  { label: "Chart of accounts", href: "/settings/accounts", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Periods", href: "/settings/periods", stage: "Weeks 2–3", available: true, show: booksReaders },
  { label: "Tax rates", href: "/settings/tax-rates", stage: "Weeks 6–7", available: true, show: booksReaders },
  {
    label: "Users & roles",
    href: "/settings/users",
    stage: "Weeks 2–3",
    available: true,
    show: (roles) => can(roles, "users.manage"),
  },
  {
    label: "Company details",
    href: "/settings/company",
    stage: "Weeks 4–5",
    available: true,
    show: (roles) => can(roles, "settings.manage"),
  },
  { label: "Audit trail", href: "/settings/audit", stage: "Weeks 13–16", available: true, show: (roles) => can(roles, "audit.view") },
  { label: "Books health", href: "/settings/books-health", stage: "Weeks 13–16", available: true, show: (roles) => can(roles, "audit.view") },
  { label: "Security", href: "/settings/security", stage: "Week 1", available: true },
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
