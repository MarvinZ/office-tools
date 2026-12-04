import { getTranslations } from "next-intl/server";

/**
 * Translated `{ error }` result for server actions outside Barbers (Barbers has
 * its own barbersAction/BarbersError). Actions return it instead of throwing:
 * Next.js hides thrown messages in production. Texts live in common.errors.
 */
export type ActionErrorCode =
  | "notAuthenticated"
  | "noFile"
  | "onlySpreadsheets"
  | "onlyImages"
  | "batchNotFound"
  | "batchProcessed"
  | "uploadNotFound"
  | "noRows"
  | "queueFailed"
  | "emailRequired";

export async function actionError(code: ActionErrorCode): Promise<{ error: string }> {
  const t = await getTranslations("common.errors");
  return { error: t(code) };
}
