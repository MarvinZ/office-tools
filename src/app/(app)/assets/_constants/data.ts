export type AssetStatus = "available" | "checked_out" | "maintenance" | "retired";
export type AssetCategory = "Electronics" | "Furniture" | "Vehicles" | "Equipment" | "Tools" | "Other";

export const ASSET_CATEGORIES: AssetCategory[] = ["Electronics", "Furniture", "Vehicles", "Equipment", "Tools", "Other"];

export const STATUS_CONFIG: Record<AssetStatus, { label: string; labelEs: string; color: string }> = {
  available:    { label: "Available",    labelEs: "Disponible",   color: "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300" },
  checked_out:  { label: "Checked Out",  labelEs: "En uso",       color: "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300" },
  maintenance:  { label: "Maintenance",  labelEs: "Mantenimiento",color: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300" },
  retired:      { label: "Retired",      labelEs: "Retirado",     color: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400" },
};
