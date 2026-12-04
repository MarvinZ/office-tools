export type ClientStatus = "active" | "inactive" | "prospect" | "blocked";
export type PaymentTerms = "immediate" | "net_15" | "net_30" | "net_60" | "net_90";

export const STATUS_CONFIG: Record<ClientStatus, { color: string; dot: string }> = {
  active:   { color: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",   dot: "bg-green-500" },
  inactive: { color: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",          dot: "bg-zinc-400" },
  prospect: { color: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",       dot: "bg-blue-500" },
  blocked:  { color: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",           dot: "bg-red-500" },
};

export const PAYMENT_TERMS_OPTIONS: PaymentTerms[] = ["immediate", "net_15", "net_30", "net_60", "net_90"];

export const INDUSTRIES = [
  "Technology", "Retail", "Food & Beverage", "Healthcare", "Construction",
  "Education", "Finance", "Real Estate", "Manufacturing", "Hospitality",
  "Logistics", "Media & Marketing", "Agriculture", "Government", "Other",
];
