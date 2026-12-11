"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Mail, MessageCircle, Printer } from "lucide-react";
import { unwrap } from "@/lib/barbers/errors";
import { emailReceiptAction, recordReceiptPrintAction } from "../actions";

/** Print (recorded: original, then copies), email to the client, WhatsApp draft. */
export default function ReceiptActions({ ticketId, whatsapp, email }: { ticketId: string; whatsapp: string | null; email: string | null }) {
  const t = useTranslations("barbers.ticketReceipt");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const btn = "inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900";

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          className={btn}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              try {
                await unwrap(recordReceiptPrintAction(ticketId));
                window.print();
                router.refresh();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            })
          }
        >
          <Printer size={14} /> {t("print")}
        </button>
        {email && (
          <button
            type="button"
            disabled={pending}
            className={btn}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const { email: to } = await unwrap(emailReceiptAction(ticketId));
                  setNote(t("emailed", { email: to }));
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                }
              })
            }
          >
            <Mail size={14} /> {t("email")}
          </button>
        )}
        {whatsapp && (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={btn}>
            <MessageCircle size={14} /> {t("whatsapp")}
          </a>
        )}
      </div>
      {note && !error && <span className="text-xs text-green-700 dark:text-green-400">{note}</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
