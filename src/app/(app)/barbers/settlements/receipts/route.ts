import * as XLSX from "xlsx";
import { zipSync } from "fflate";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { can } from "@/lib/barbers/permissions";
import { getReceipts } from "@/services/barbers/receipts";
import { buildReceiptWorkbook } from "@/lib/barbers/settlement-document";
import { fortnightKey, parseFortnightKey } from "@/lib/barbers/settlement";
import { parseVersion } from "../_lib/closing-status";
import { receiptFileName, receiptLabels } from "@/services/barbers/receipt-labels";

export const dynamic = "force-dynamic";

/**
 * GET ?period=YYYY-MM-H[&version=N][&barber=id] → one person's receipt as
 * .xlsx, or every receipt of the fortnight in one .zip (NOURA reconciliation
 * §10.2). Route handlers skip the layouts: role, tenant and tool are checked here.
 */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !can(me.role, "view")) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) return new Response("Forbidden", { status: 403 });

  const params = new URL(request.url).searchParams;
  const fortnight = parseFortnightKey(params.get("period"));
  if (!fortnight) return new Response("Invalid period", { status: 400 });
  const key = fortnightKey(fortnight);
  const view = await getReceipts(tenant.id, fortnight, parseVersion(params.get("version")));
  const barber = params.get("barber");
  const selected = barber ? view.receipts.filter((r) => r.barberId === barber) : view.receipts;
  if (selected.length === 0) return new Response("Not found", { status: 404 });

  const files: Record<string, Uint8Array> = {};
  for (const r of selected) {
    const wb = buildReceiptWorkbook(r, await receiptLabels(tenant.name, fortnight, view.status, r));
    files[receiptFileName(r, key)] = new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
  }

  if (barber) {
    const [name, bytes] = Object.entries(files)[0];
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="receipt.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  }
  const zip = zipSync(files);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="comprobantes-${key}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
