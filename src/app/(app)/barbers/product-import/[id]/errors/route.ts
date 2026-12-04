import { importErrorsResponse } from "@/services/barbers/import-routes";

export const dynamic = "force-dynamic";

/** GET → the import's errors file (.xlsx): rows not written and why. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return importErrorsResponse("products", (await params).id);
}
