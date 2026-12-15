/** Words shown on screens for database codes. */

export const VOUCHER_TYPE_LABELS: Record<string, string> = {
  PAYMENT: "Payment",
  RECEIPT: "Receipt",
  JOURNAL: "Journal",
  CONTRA: "Contra",
  SALES: "Sales",
  PURCHASE: "Purchase",
  CREDIT_NOTE: "Credit note",
  DEBIT_NOTE: "Debit note",
};

export const VOUCHER_TYPE_HELP: Record<string, string> = {
  PAYMENT: "Money paid out. Debit what it was for; credit the cash, bank or wallet it came from.",
  RECEIPT: "Money received. Debit the cash, bank or wallet it went into; credit where it came from.",
  JOURNAL: "Adjustments with no cash, such as depreciation or corrections.",
  CONTRA: "Money moved between cash, bank and wallet accounts, such as a cash deposit.",
};

export const VOUCHER_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting to post",
  POSTED: "Posted",
  CANCELLED: "Cancelled",
};

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  EQUITY: "Equity",
  INCOME: "Income",
  EXPENSE: "Expenses",
};

export const ACCOUNT_TYPE_ORDER = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  INDUSTRIAL: "Industrial",
  GOVERNMENT: "Government / utility",
};

export const PROJECT_TYPE_LABELS: Record<string, string> = {
  ROOFTOP: "Rooftop",
  ON_GRID: "On-grid",
  HYBRID: "Hybrid",
  OFF_GRID: "Off-grid",
  BIPV: "BIPV",
  BESS: "Battery storage (BESS)",
  UTILITY_SCALE: "Utility-scale",
  EV_CHARGING: "EV charging",
  CONSTRUCTION: "Construction",
  OTHER: "Other",
};

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  PLANNED: "Planned",
  RUNNING: "Running",
  COMMISSIONED: "Commissioned",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export const MILESTONE_TRIGGER_LABELS: Record<string, string> = {
  ADVANCE: "Advance",
  DELIVERY: "On delivery",
  COMMISSIONING: "On commissioning",
  RETENTION: "Retention (end of defect liability)",
  OTHER: "Other",
};

export const CREDIT_NOTE_REASON_LABELS: Record<string, string> = {
  RETURN: "Goods returned",
  PRICE_REDUCTION: "Price reduced",
  CANCELLATION: "Supply cancelled",
  OTHER: "Other",
};
