import { notFound } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireTenant } from "@/services/tenants";
import { getBarber } from "@/services/barbers/barbers";
import { listLocations } from "@/services/barbers/locations";
import EditBarberModal from "./_components/edit-barber-modal";
import BarberLocationsEditor from "./_components/barber-locations-editor";
import BarberRatesEditor from "./_components/barber-rates-editor";
import BarberSettlementEditor from "./_components/barber-settlement-editor";
import BarberPaymentEditor from "./_components/barber-payment-editor";
import AuditList from "../../_components/audit-list";
import RateChangesEditor from "./_components/rate-changes-editor";
import { listRateChanges } from "@/services/barbers/rate-changes";
import { todayBusinessDate } from "@/lib/barbers/dates";
import { listBarberAudit } from "@/services/barbers/audit";

export const dynamic = "force-dynamic";

const STATUS_COLORS: Record<string, string> = {
  active: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  inactive: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export default async function BarberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [tenant, t, tc] = await Promise.all([requireTenant(), getTranslations("barbers"), getTranslations("common")]);

  const [barber, allLocations, history, rateChanges] = await Promise.all([
    getBarber(tenant.id, id),
    listLocations(tenant.id),
    listBarberAudit(tenant.id, { barberId: id, limit: 15 }),
    listRateChanges(tenant.id, id),
  ]);
  if (!barber) notFound();

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-10">
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <Link href="/barbers/barbers" className="hover:text-black dark:hover:text-white">{t("barbersPage.title")}</Link>
        <span>›</span>
        <span className="text-black dark:text-white">{barber.firstName} {barber.lastName}</span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 text-xl font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {barber.firstName[0]}{barber.lastName[0]}
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-black dark:text-white">{barber.firstName} {barber.lastName}</h1>
            <p className="mt-0.5 text-sm text-zinc-500">{barber.email ?? barber.phone ?? tc("notApplicable")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${STATUS_COLORS[barber.status]}`}>
            {t(`status.${barber.status}`)}
          </span>
          <EditBarberModal barber={barber} />
        </div>
      </div>

      {barber.notes && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">{t("barberDetail.sectionNotes")}</p>
          <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{barber.notes}</p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionLocations")}</h2>
        <BarberLocationsEditor barberId={barber.id} allLocations={allLocations} assignedLocationIds={barber.assignedLocations.map((l) => l.locationId)} />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionRates")}</h2>
        <BarberRatesEditor barberId={barber.id} rates={barber.effectiveRates} />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionRateChanges")}</h2>
        <RateChangesEditor
          barberId={barber.id}
          services={barber.effectiveRates.map((r) => ({ id: r.serviceId, name: r.serviceName }))}
          changes={rateChanges}
          today={todayBusinessDate()}
        />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionSettlement")}</h2>
        <BarberSettlementEditor
          barberId={barber.id}
          initial={{
            appliesMaintenance: barber.appliesMaintenance,
            ivaBaseRate: barber.ivaBaseRate,
            ivaInformative: barber.ivaInformative,
            fortnightlyAddition: barber.fortnightlyAddition,
            shortfallToSalary: barber.shortfallToSalary,
            fixedCommissionRate: barber.fixedCommissionRate,
          }}
        />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionPayment")}</h2>
        <BarberPaymentEditor
          barberId={barber.id}
          initial={{ idNumber: barber.idNumber, iban: barber.iban, bankName: barber.bankName, aliases: barber.aliases }}
        />
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-black dark:text-white">{t("barberDetail.sectionHistory")}</h2>
          <Link href={`/barbers/history?barber=${barber.id}`} className="text-xs text-zinc-500 underline hover:text-black dark:hover:text-white">
            {t("barberDetail.historyViewAll")}
          </Link>
        </div>
        <AuditList entries={history} names={{}} showBarber={false} />
      </div>
    </div>
  );
}
