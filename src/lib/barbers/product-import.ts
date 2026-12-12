import Decimal from "decimal.js";
import { normalizeText } from "./closing-import/normalize";
import { activeOf, cellOf, idKey, numberOf, textOf, type ColumnMapping, type ImportField, type SheetRows } from "./bulk-import";

/**
 * Products & inventory bulk import (NOURA "Módulo Productos e inventario",
 * Dec 2026). Pure planner. The admin must pick the mode explicitly; the
 * system never guesses whether to add or replace stock:
 *
 *   new     create new products with their initial stock; existing ones
 *           follow the duplicate decision (skip / update / add / count / review)
 *   add     add the file's quantities to current stock
 *   count   physical count: replace stock with the counted quantity
 *   update  change prices and catalog data, stock untouched unless
 *           `updateStock` is ticked (then it's replaced, like a count)
 *
 * Existing products are recognized by SKU, barcode or internal code, and by
 * name when the row has no code that matches.
 */

export const PRODUCT_FIELDS = [
  { key: "sku", aliases: ["sku"] },
  { key: "internalCode", aliases: ["codigo interno", "codigo", "internal code", "code"] },
  { key: "barcode", aliases: ["codigo de barras", "barras", "barcode", "ean"] },
  { key: "name", aliases: ["nombre", "producto", "nombre del producto", "name", "product"], required: true },
  { key: "description", aliases: ["descripcion", "description"] },
  { key: "category", aliases: ["categoria", "category"] },
  { key: "brand", aliases: ["marca", "brand"] },
  { key: "supplier", aliases: ["proveedor", "supplier", "vendor"] },
  { key: "cost", aliases: ["costo", "cost"] },
  { key: "price", aliases: ["precio base", "precio sin iva", "precio", "price"] },
  { key: "cardPrice", aliases: ["precio tarjeta", "precio para tarjeta", "card price"] },
  { key: "collaboratorPrice", aliases: ["precio colaborador", "precio al colaborador", "precio interno", "collaborator price"] },
  { key: "commission", aliases: ["comision", "commission"] },
  { key: "chargesIva", aliases: ["cobrar con iva", "con iva", "iva", "charges iva"] },
  { key: "quantity", aliases: ["cantidad disponible", "cantidad", "existencias", "stock", "quantity"] },
  { key: "minStock", aliases: ["stock minimo", "minimo", "min stock"] },
  { key: "unit", aliases: ["unidad de medida", "unidad", "unit"] },
  { key: "location", aliases: ["sucursal", "ubicacion", "sede", "location"] },
  { key: "status", aliases: ["estado", "status"] },
] as const satisfies readonly ImportField[];

export type ProductField = (typeof PRODUCT_FIELDS)[number]["key"];
export type ProductImportMode = "new" | "add" | "count" | "update";
export const PRODUCT_IMPORT_MODES: ProductImportMode[] = ["new", "add", "count", "update"];
export type ProductDuplicateAction = "skip" | "update" | "add" | "count" | "review";
export const PRODUCT_DUPLICATE_ACTIONS: ProductDuplicateAction[] = ["skip", "update", "add", "count", "review"];

export type ProductInfo = {
  name: string | null;
  sku: string | null;
  internalCode: string | null;
  barcode: string | null;
  description: string | null;
  category: string | null;
  brand: string | null;
  supplier: string | null;
  cost: number | null;
  price: number | null;
  cardPrice: number | null;
  collaboratorPrice: number | null;
  commissionAmount: number | null;
  chargesIva: boolean | null;
  unit: string | null;
  status: "active" | "inactive" | null;
};
type InfoKey = keyof ProductInfo;
const INFO_KEYS: InfoKey[] = ["name", "sku", "internalCode", "barcode", "description", "category", "brand", "supplier", "cost", "price", "cardPrice", "collaboratorPrice", "commissionAmount", "chargesIva", "unit", "status"];

export type ExistingProduct = { id: string } & { [K in InfoKey]: ProductInfo[K] } & {
  /** locationId → quantity on hand. */
  stock: Record<string, number>;
};

export type ProductIssue = {
  code:
    | "missingName"
    | "missingPrice"
    | "invalidNumber"
    | "negativeNumber"
    | "invalidStatus"
    | "invalidYesNo"
    | "unknownLocation"
    | "missingLocation"
    | "missingQuantity"
    | "notFound"
    | "duplicateInFile"
    | "ambiguousMatch"
    | "matchedByName"
    | "priceBelowCost";
  field?: ProductField;
  severity: "error" | "warning";
  values?: Record<string, string | number>;
};

export type ProductRowPlan = {
  row: number;
  info: ProductInfo;
  quantity: number | null;
  minStock: number | null;
  locationId: string | null;
  action: "create" | "update" | "add" | "count" | "skip" | "review" | "error";
  productId: string | null;
  matchedBy: "sku" | "barcode" | "internalCode" | "name" | null;
  issues: ProductIssue[];
  changes: Partial<Record<InfoKey, [unknown, unknown]>>;
  /** Stock at the row's location before and after (null = stock untouched). */
  stock: { before: number; after: number } | null;
};

export type ProductPlan = {
  rows: ProductRowPlan[];
  counts: Record<ProductRowPlan["action"], number> & { warnings: number };
};

export function planProductImport(input: {
  sheet: SheetRows;
  mapping: ColumnMapping<ProductField>;
  mode: ProductImportMode;
  /** Where stock goes when the row has no location of its own. */
  locationId: string | null;
  updateStock: boolean;
  existing: ExistingProduct[];
  locations: { id: string; name: string }[];
  decisions: Record<number, ProductDuplicateAction>;
  defaultAction: ProductDuplicateAction;
}): ProductPlan {
  const { sheet, mapping, mode, existing, locations, decisions, defaultAction } = input;
  const index = { sku: new Map<string, string>(), barcode: new Map<string, string>(), internalCode: new Map<string, string>(), name: new Map<string, string>() };
  for (const p of existing) {
    for (const k of ["sku", "barcode", "internalCode"] as const) {
      const key = idKey(p[k]);
      if (key) index[k].set(key, p.id);
    }
    if (p.name) index.name.set(normalizeText(p.name), p.id);
  }
  const byId = new Map(existing.map((p) => [p.id, p]));
  const locationByName = new Map(locations.map((l) => [normalizeText(l.name), l.id]));
  const seen = new Map<string, number>(); // code/name key → first row

  const rows = sheet.rows.map(({ row, cells }): ProductRowPlan => {
    const issues: ProductIssue[] = [];
    const err = (code: ProductIssue["code"], field?: ProductField, values?: ProductIssue["values"]) => issues.push({ code, field, severity: "error", values });
    const get = (k: ProductField) => cellOf(cells, mapping, k);
    const num = (k: ProductField): number | null => {
      const v = numberOf(get(k));
      if (v == null) return null;
      if (Number.isNaN(v)) {
        err("invalidNumber", k, { value: String(get(k)) });
        return null;
      }
      if (v < 0) {
        err("negativeNumber", k, { value: v });
        return null;
      }
      return v;
    };

    const active = activeOf(get("status"));
    if (active === "invalid") err("invalidStatus", "status", { value: String(get("status")) });
    const iva = activeOf(get("chargesIva"));
    if (iva === "invalid") err("invalidYesNo", "chargesIva", { value: String(get("chargesIva")) });
    const info: ProductInfo = {
      name: textOf(get("name"))?.replace(/\s+/g, " ") ?? null,
      sku: textOf(get("sku")),
      internalCode: textOf(get("internalCode")),
      barcode: textOf(get("barcode")),
      description: textOf(get("description")),
      category: textOf(get("category")),
      brand: textOf(get("brand")),
      supplier: textOf(get("supplier")),
      cost: num("cost"),
      price: num("price"),
      cardPrice: num("cardPrice"),
      collaboratorPrice: num("collaboratorPrice"),
      commissionAmount: num("commission"),
      chargesIva: iva === "invalid" ? null : iva,
      unit: textOf(get("unit")),
      status: active === "invalid" || active === null ? null : active ? "active" : "inactive",
    };
    const quantity = num("quantity");
    const minStock = num("minStock");

    const locText = textOf(get("location"));
    let locationId = input.locationId;
    if (locText) {
      locationId = locationByName.get(normalizeText(locText)) ?? null;
      if (!locationId) err("unknownLocation", "location", { value: locText });
    }

    // Match: any code that hits a product; two codes hitting different products is ambiguous.
    const codeHits = new Map<string, "sku" | "barcode" | "internalCode">();
    for (const k of ["sku", "barcode", "internalCode"] as const) {
      const key = idKey(info[k]);
      const id = key ? index[k].get(key) : undefined;
      if (id && !codeHits.has(id)) codeHits.set(id, k);
    }
    let productId: string | null = null;
    let matchedBy: ProductRowPlan["matchedBy"] = null;
    if (codeHits.size > 1) err("ambiguousMatch", undefined, { count: codeHits.size });
    else if (codeHits.size === 1) [[productId, matchedBy]] = [...codeHits.entries()];
    else if (info.name) {
      const id = index.name.get(normalizeText(info.name));
      if (id) {
        productId = id;
        matchedBy = "name";
        issues.push({ code: "matchedByName", severity: "warning" });
      }
    }
    // Selling below cost is allowed but worth a second look (master spec §10.1).
    if (info.cost != null && info.price != null && info.price < info.cost) {
      issues.push({ code: "priceBelowCost", field: "price", severity: "warning", values: { price: info.price, cost: info.cost } });
    }

    // The same product twice in one file.
    const keys = [
      ...(["sku", "barcode", "internalCode"] as const).map((k) => idKey(info[k])).filter((k): k is string => !!k).map((k) => `c:${k}`),
      ...(productId ? [`p:${productId}`] : info.name ? [`n:${normalizeText(info.name)}`] : []),
    ];
    const dup = keys.map((k) => seen.get(k)).find((r) => r != null);
    if (dup) err("duplicateInFile", undefined, { row: dup });
    for (const k of keys) if (!seen.has(k)) seen.set(k, row);

    const current = productId ? byId.get(productId)! : null;
    const before = current && locationId ? (current.stock[locationId] ?? 0) : 0;
    const base = { row, info, quantity, minStock, locationId, productId, matchedBy, issues, changes: {}, stock: null };

    // Which action this row gets.
    let action: ProductRowPlan["action"];
    if (!current) {
      if (codeHits.size > 1) {
        action = "error"; // already reported as ambiguous
      } else if (mode !== "new") {
        err("notFound");
        action = "error";
      } else {
        if (!info.name) err("missingName", "name");
        if (info.price == null && !issues.some((i) => i.field === "price")) err("missingPrice", "price");
        action = "create";
      }
    } else if (mode === "new") action = decisions[row] ?? defaultAction;
    else if (mode === "update") action = "update";
    else action = mode;

    if (issues.some((i) => i.severity === "error")) return { ...base, action: "error" };
    if (action === "skip" || action === "review") return { ...base, action };

    const needsQty = action === "add" || action === "count";
    const touchesStock = needsQty || action === "create" || (action === "update" && input.updateStock && quantity != null);
    if (needsQty && quantity == null) {
      err("missingQuantity", "quantity");
      return { ...base, action: "error" };
    }
    if ((touchesStock || minStock != null) && !locationId) {
      err("missingLocation", "location");
      return { ...base, action: "error" };
    }

    const changes: ProductRowPlan["changes"] = {};
    if (action === "update" && current) {
      for (const k of INFO_KEYS) {
        const next = info[k];
        if (next == null || next === "") continue;
        if (String(current[k] ?? "") !== String(next)) changes[k] = [current[k], next];
      }
    }
    let stock: ProductRowPlan["stock"] = null;
    if (touchesStock) {
      const q = quantity ?? 0;
      const after = action === "add" ? new Decimal(before).plus(q).toNumber() : q;
      stock = { before, after };
    }
    return { ...base, action, changes, stock };
  });

  const counts = { create: 0, update: 0, add: 0, count: 0, skip: 0, review: 0, error: 0, warnings: 0 };
  for (const r of rows) {
    counts[r.action]++;
    if (r.issues.some((i) => i.severity === "warning")) counts.warnings++;
  }
  return { rows, counts };
}
