import { normalizeText } from "./closing-import/normalize";
import {
  activeOf,
  cellOf,
  dateOf,
  EMAIL_RE,
  emailKey,
  idKey,
  phoneKey,
  textOf,
  type ColumnMapping,
  type ImportField,
  type SheetRows,
} from "./bulk-import";

/**
 * Client bulk import (NOURA "Módulo Clientes – importación masiva", Dec 2026).
 * Pure planner: validates every row, finds possible duplicates by phone, ID
 * number or email (against existing clients and earlier rows of the file) and
 * applies the admin's decision for each duplicate:
 *
 *   skip    keep the existing client unchanged
 *   update  overwrite its fields with the file's non-empty values
 *   merge   only fill the fields it doesn't have yet (notes are appended)
 *   review  leave it pending for a manual decision (nothing written)
 *
 * Rows with errors are never written; they go to the errors file.
 */

export const CLIENT_FIELDS = [
  { key: "fullName", aliases: ["nombre completo", "nombre", "cliente", "name", "full name"], required: true },
  { key: "phone", aliases: ["telefono", "celular", "movil", "whatsapp", "phone"] },
  { key: "email", aliases: ["correo electronico", "correo", "email", "e-mail"] },
  { key: "idType", aliases: ["tipo de identificacion", "tipo identificacion", "tipo de documento", "id type"] },
  { key: "idNumber", aliases: ["identificacion", "numero de identificacion", "cedula", "documento", "id number"] },
  { key: "birthDate", aliases: ["fecha de nacimiento", "nacimiento", "cumpleanos", "birth date", "birthday"] },
  { key: "origin", aliases: ["origen", "como nos conocio", "medio", "source", "origin"] },
  { key: "location", aliases: ["sucursal", "sede", "location", "branch"] },
  { key: "notes", aliases: ["observaciones", "notas", "notes", "comments"] },
  { key: "status", aliases: ["estado", "status"] },
] as const satisfies readonly ImportField[];

export type ClientField = (typeof CLIENT_FIELDS)[number]["key"];
export type DuplicateAction = "skip" | "update" | "merge" | "review";
export const DUPLICATE_ACTIONS: DuplicateAction[] = ["skip", "update", "merge", "review"];

/** Fields an import may write (fullName included: it's the client's main identification). */
export type ClientValues = {
  fullName: string;
  phone: string | null;
  email: string | null;
  idType: string | null;
  idNumber: string | null;
  birthDate: string | null;
  origin: string | null;
  locationId: string | null;
  notes: string | null;
  status: "active" | "inactive" | null;
};
type WritableKey = keyof ClientValues;
const WRITABLE: WritableKey[] = ["fullName", "phone", "email", "idType", "idNumber", "birthDate", "origin", "locationId", "notes", "status"];

export type ExistingClient = { id: string } & { [K in WritableKey]: ClientValues[K] | null };

export type ClientIssue = {
  code:
    | "missingName"
    | "invalidPhone"
    | "invalidEmail"
    | "invalidDate"
    | "futureDate"
    | "unknownLocation"
    | "invalidStatus"
    | "duplicateInFile"
    | "ambiguousDuplicate"
    | "noContact";
  field?: ClientField;
  severity: "error" | "warning";
  values?: Record<string, string | number>;
};

export type ClientRowPlan = {
  row: number;
  values: ClientValues;
  action: "create" | "update" | "merge" | "skip" | "review" | "error";
  issues: ClientIssue[];
  duplicate: { id: string; name: string; by: ("phone" | "email" | "idNumber")[] } | null;
  /** update/merge: field → [current, new]. */
  changes: Partial<Record<WritableKey, [unknown, unknown]>>;
};

export type ClientPlan = {
  rows: ClientRowPlan[];
  counts: { create: number; update: number; merge: number; skip: number; review: number; error: number; warnings: number };
};

/** The same phone, email or ID written differently ("+506 8888-1111" vs "88881111") isn't a change. */
function sameValue(k: WritableKey, now: unknown, next: unknown): boolean {
  if (k === "phone") return phoneKey(now as string | null) === phoneKey(next as string | null);
  if (k === "email") return emailKey(now as string | null) === emailKey(next as string | null);
  if (k === "idNumber") return idKey(now as string | null) === idKey(next as string | null);
  return String(now ?? "") === String(next ?? "");
}

export function planClientImport(input: {
  sheet: SheetRows;
  mapping: ColumnMapping<ClientField>;
  existing: ExistingClient[];
  locations: { id: string; name: string }[];
  /** Decision per Excel row for duplicates; `defaultAction` for the rest. */
  decisions: Record<number, DuplicateAction>;
  defaultAction: DuplicateAction;
  today: string;
}): ClientPlan {
  const { sheet, mapping, existing, locations, decisions, defaultAction, today } = input;
  const byPhone = new Map<string, ExistingClient[]>();
  const byEmail = new Map<string, ExistingClient[]>();
  const byId = new Map<string, ExistingClient[]>();
  const push = (m: Map<string, ExistingClient[]>, k: string | null, c: ExistingClient) => {
    if (k) m.set(k, [...(m.get(k) ?? []), c]);
  };
  for (const c of existing) {
    push(byPhone, phoneKey(c.phone), c);
    push(byEmail, emailKey(c.email), c);
    push(byId, idKey(c.idNumber), c);
  }
  const locationByName = new Map(locations.map((l) => [normalizeText(l.name), l.id]));
  const seen = { phone: new Map<string, number>(), email: new Map<string, number>(), id: new Map<string, number>() };

  const rows: ClientRowPlan[] = sheet.rows.map(({ row, cells }) => {
    const issues: ClientIssue[] = [];
    const err = (code: ClientIssue["code"], field?: ClientField, values?: ClientIssue["values"]) => issues.push({ code, field, severity: "error", values });
    const get = (k: ClientField) => cellOf(cells, mapping, k);

    const fullName = textOf(get("fullName"))?.replace(/\s+/g, " ") ?? "";
    if (!fullName) err("missingName", "fullName");

    const phone = textOf(get("phone"));
    const pk = phoneKey(phone);
    if (phone && (!pk || pk.length < 7 || pk.length > 15)) err("invalidPhone", "phone", { value: phone });

    const email = textOf(get("email"))?.toLowerCase() ?? null;
    if (email && !EMAIL_RE.test(email)) err("invalidEmail", "email", { value: email });

    const birth = dateOf(get("birthDate"));
    if (birth === "invalid") err("invalidDate", "birthDate", { value: String(get("birthDate")) });
    else if (birth && birth > today) err("futureDate", "birthDate", { value: birth });

    const locText = textOf(get("location"));
    const locationId = locText ? (locationByName.get(normalizeText(locText)) ?? null) : null;
    if (locText && !locationId) err("unknownLocation", "location", { value: locText });

    const active = activeOf(get("status"));
    if (active === "invalid") err("invalidStatus", "status", { value: String(get("status")) });

    if (!phone && !email) issues.push({ code: "noContact", severity: "warning" });

    const values: ClientValues = {
      fullName,
      phone,
      email,
      idType: textOf(get("idType")),
      idNumber: textOf(get("idNumber")),
      birthDate: birth === "invalid" ? null : birth,
      origin: textOf(get("origin")),
      locationId,
      notes: textOf(get("notes")),
      status: active === "invalid" || active === null ? null : active ? "active" : "inactive",
    };

    // Same person twice in the file: the later row is an error (fix the file).
    const ek = emailKey(email);
    const ik = idKey(values.idNumber);
    const dupRow = (pk && seen.phone.get(pk)) || (ek && seen.email.get(ek)) || (ik && seen.id.get(ik));
    if (dupRow) err("duplicateInFile", undefined, { row: dupRow });
    if (pk && !seen.phone.has(pk)) seen.phone.set(pk, row);
    if (ek && !seen.email.has(ek)) seen.email.set(ek, row);
    if (ik && !seen.id.has(ik)) seen.id.set(ik, row);

    // Possible duplicates among existing clients.
    const hits = new Map<string, { client: ExistingClient; by: ("phone" | "email" | "idNumber")[] }>();
    const hit = (list: ExistingClient[] | undefined, by: "phone" | "email" | "idNumber") => {
      for (const c of list ?? []) {
        const h = hits.get(c.id) ?? { client: c, by: [] };
        h.by.push(by);
        hits.set(c.id, h);
      }
    };
    hit(pk ? byPhone.get(pk) : undefined, "phone");
    hit(ek ? byEmail.get(ek) : undefined, "email");
    hit(ik ? byId.get(ik) : undefined, "idNumber");
    const matches = [...hits.values()];
    const duplicate = matches.length > 0 ? { id: matches[0].client.id, name: matches[0].client.fullName ?? "", by: matches[0].by } : null;

    const hasError = issues.some((i) => i.severity === "error");
    if (hasError) return { row, values, action: "error", issues, duplicate, changes: {} };
    if (!duplicate) return { row, values, action: "create", issues, duplicate, changes: {} };
    if (matches.length > 1) {
      issues.push({ code: "ambiguousDuplicate", severity: "warning", values: { count: matches.length } });
      return { row, values, action: "review", issues, duplicate, changes: {} };
    }

    const decision = decisions[row] ?? defaultAction;
    if (decision === "skip" || decision === "review") return { row, values, action: decision, issues, duplicate, changes: {} };
    const current = matches[0].client;
    const changes: ClientRowPlan["changes"] = {};
    for (const k of WRITABLE) {
      const next = values[k];
      if (next == null || next === "") continue;
      const now = current[k];
      if (decision === "merge") {
        if (k === "notes" && now && now !== next && !String(now).includes(String(next))) changes.notes = [now, `${now}\n${next}`];
        else if (now == null || now === "") changes[k] = [now, next];
      } else if (!sameValue(k, now, next)) changes[k] = [now, next];
    }
    return { row, values, action: Object.keys(changes).length === 0 ? "skip" : decision, issues, duplicate, changes };
  });

  const counts = { create: 0, update: 0, merge: 0, skip: 0, review: 0, error: 0, warnings: 0 };
  for (const r of rows) {
    counts[r.action]++;
    if (r.issues.some((i) => i.severity === "warning")) counts.warnings++;
  }
  return { rows, counts };
}
