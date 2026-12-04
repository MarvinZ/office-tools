export type ProviderStatus = "active" | "inactive" | "blocked";
export type PaymentTerms = "immediate" | "net_15" | "net_30" | "net_60" | "net_90";

export const STATUS_CONFIG: Record<ProviderStatus, { color: string; dot: string }> = {
  active:   { color: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300", dot: "bg-green-500" },
  inactive: { color: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",        dot: "bg-zinc-400" },
  blocked:  { color: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",         dot: "bg-red-500" },
};

export const PAYMENT_TERMS_OPTIONS: PaymentTerms[] = ["immediate", "net_15", "net_30", "net_60", "net_90"];

export const PROVIDER_CATEGORIES = [
  "Technology & Software", "Office Supplies", "Marketing & Design", "Legal & Accounting",
  "Logistics & Shipping", "Raw Materials", "Manufacturing", "Cleaning & Maintenance",
  "Security", "HR & Staffing", "Financial Services", "Food & Catering",
  "Utilities", "Real Estate", "Consulting", "Other",
];
