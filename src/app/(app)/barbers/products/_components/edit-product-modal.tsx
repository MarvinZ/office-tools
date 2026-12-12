"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import type { ProductRow } from "@/services/barbers/products";
import { updateProductAction } from "../actions";
import { unwrap } from "@/lib/barbers/errors";

export default function EditProductModal({ product }: { product: ProductRow }) {
  const t = useTranslations("barbers");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(product.price);
  const [commission, setCommission] = useState(product.commissionAmount);
  const [collaboratorPrice, setCollaboratorPrice] = useState(product.collaboratorPrice ?? "");
  const [chargesIva, setChargesIva] = useState(product.chargesIva);
  const [status, setStatus] = useState<"active" | "inactive">(product.status);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsedPrice = parseFloat(price);
    const parsedCommission = commission.trim() === "" ? 0 : parseFloat(commission);
    if (!Number.isFinite(parsedCommission) || parsedCommission < 0 || parsedCommission > parsedPrice) return;
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) return;
    const parsedCollaborator = collaboratorPrice.trim() === "" ? null : parseFloat(collaboratorPrice);
    if (parsedCollaborator != null && (!Number.isFinite(parsedCollaborator) || parsedCollaborator < 0)) return;
    startTransition(async () => {
      await unwrap(updateProductAction(product.id, { name, price: parsedPrice, commissionAmount: parsedCommission, collaboratorPrice: parsedCollaborator, chargesIva, status }));
      router.refresh();
      setOpen(false);
    });
  }

  const inputCls = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:focus:ring-white";
  const labelCls = "block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1";

  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-black dark:hover:text-white">
        <Pencil size={12} />
        {tc("edit")}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-10 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
              <h2 className="text-lg font-semibold text-black dark:text-white">{t("productForm.editTitle")}</h2>
              <button onClick={() => setOpen(false)} className="text-zinc-400 hover:text-black dark:hover:text-white">✕</button>
            </div>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-6 py-5">
              <div>
                <label className={labelCls}>{t("productForm.fieldName")} *</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>{t("productForm.fieldPrice")} *</label>
                <input required type="number" min="0" step="0.01" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} />
                {/* Editing the price only affects future sales — past sales keep
                    the unit price snapshotted onto them at the time of sale. */}
                <p className="mt-1 text-xs text-zinc-400">{t("productForm.editPriceHint")}</p>
              </div>
              <div>
                <label className={labelCls} htmlFor="productCommissionEdit">{t("productForm.fieldCommission")}</label>
                <input id="productCommissionEdit" type="number" min="0" step="0.01" inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} className={inputCls} />
                <p className="mt-1 text-xs text-zinc-400">{t("productForm.commissionHint")}</p>
              </div>
              <div>
                <label className={labelCls} htmlFor="productCollaboratorPrice">{t("productForm.fieldCollaboratorPrice")}</label>
                <input id="productCollaboratorPrice" type="number" min="0" step="0.01" inputMode="decimal" value={collaboratorPrice} onChange={(e) => setCollaboratorPrice(e.target.value)} placeholder={price} className={inputCls} />
                <p className="mt-1 text-xs text-zinc-400">{t("productForm.collaboratorPriceHint")}</p>
              </div>
              <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <input type="checkbox" checked={chargesIva} onChange={(e) => setChargesIva(e.target.checked)} className="mt-1" />
                <span>
                  {t("productForm.fieldChargesIva")}
                  <span className="block text-xs text-zinc-400">{t("productForm.chargesIvaHint")}</span>
                </span>
              </label>
              <div>
                <label className={labelCls}>{t("productForm.fieldStatus")}</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as "active" | "inactive")} className={inputCls}>
                  <option value="active">{t("status.active")}</option>
                  <option value="inactive">{t("status.inactive")}</option>
                </select>
              </div>
              <div className="flex justify-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-400">
                  {tc("cancel")}
                </button>
                <button type="submit" disabled={pending} className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200">
                  {pending ? tc("saving") : tc("saveChanges")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
