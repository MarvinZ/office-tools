"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Camera, X } from "lucide-react";
import { unwrap } from "@/lib/barbers/errors";
import { BarberAvatar } from "../../../_components/barber-avatar";
import { removeBarberPhotoAction, uploadBarberPhotoAction } from "../actions";

/** The person's photo with upload / remove (admins only; the page is under "configure"). */
export default function BarberPhoto({ barberId, name, photoUrl }: { barberId: string; name: string; photoUrl: string | null }) {
  const t = useTranslations("barbers.barberDetail");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(fn: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative">
        <BarberAvatar name={name} photoUrl={photoUrl} size={64} />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={pending}
          title={t("photoUpload")}
          aria-label={t("photoUpload")}
          className="absolute -bottom-1 -right-1 rounded-full border border-zinc-200 bg-white p-1 text-zinc-600 shadow-sm hover:text-black disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
        >
          <Camera size={12} />
        </button>
        {photoUrl && (
          <button
            type="button"
            onClick={() => run(() => unwrap(removeBarberPhotoAction(barberId)))}
            disabled={pending}
            title={t("photoRemove")}
            aria-label={t("photoRemove")}
            className="absolute -right-1 -top-1 rounded-full border border-zinc-200 bg-white p-0.5 text-zinc-500 shadow-sm hover:text-red-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <X size={10} />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const fd = new FormData();
          fd.set("file", file);
          run(() => unwrap(uploadBarberPhotoAction(barberId, fd)));
        }}
      />
      {error && <span className="max-w-40 text-center text-xs text-red-600">{error}</span>}
    </div>
  );
}
