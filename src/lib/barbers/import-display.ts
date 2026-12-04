/**
 * What the import screens show for each row (clients and products share the
 * same preview table). Built server-side from the plans; plain data.
 */
export type ImportIssueView = { code: string; field?: string; severity: string; values?: Record<string, string | number> };

export type ImportRowView = {
  row: number;
  action: string;
  name: string;
  /** Existing record it matched (name) and how. */
  match: { name: string; by: string[] } | null;
  /** The admin may choose what to do with this row (a duplicate). */
  decidable: boolean;
  issues: ImportIssueView[];
  changes: { field: string; from: string; to: string }[];
  stock: { before: number; after: number } | null;
};

export type ImportPreview = { counts: Record<string, number>; rows: ImportRowView[] };

export function showValue(v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "✓" : "✗";
  return String(v);
}
