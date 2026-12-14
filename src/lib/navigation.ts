export type NavItem = {
  label: string;
  href: string;
  /** Delivery stage from the PRD plan. */
  stage: string;
  /** False until the module's pages are built. */
  available: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/", stage: "Week 1", available: true },
  { label: "Vouchers", href: "/vouchers", stage: "Weeks 2–3", available: true },
  { label: "Sales & receivables", href: "/sales", stage: "Weeks 4–5", available: false },
  { label: "Purchases & payables", href: "/purchases", stage: "Weeks 6–7", available: false },
  { label: "Cash & bank", href: "/banking", stage: "Week 8", available: false },
  { label: "Expenses", href: "/expenses", stage: "Week 8", available: false },
  { label: "Projects", href: "/projects", stage: "Weeks 9–10", available: false },
  { label: "VAT & tax", href: "/tax", stage: "Weeks 9–10", available: false },
  { label: "Reports", href: "/reports", stage: "Weeks 9–10", available: false },
  { label: "Chart of accounts", href: "/settings/accounts", stage: "Weeks 2–3", available: true },
  { label: "Periods", href: "/settings/periods", stage: "Weeks 2–3", available: true },
  { label: "Users & roles", href: "/settings/users", stage: "Weeks 2–3", available: false },
  { label: "Security", href: "/settings/security", stage: "Week 1", available: true },
];

/** True when `href` is the current page or one of its sub-pages. */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
