import { getTranslations } from "next-intl/server";
import { currentUser } from "@clerk/nextjs/server";
import { requireTenant } from "@/services/tenants";
import { listBarbers, listBarbersAtLocation } from "@/services/barbers/barbers";
import { listLocations } from "@/services/barbers/locations";
import { listServices, getMostUsedServicesAtLocation } from "@/services/barbers/catalog";
import { listPaymentMethods, ensureDefaultPaymentMethods } from "@/services/barbers/payment-methods";
import { listActivities, resolveEffectiveCommissionRates } from "@/services/barbers/activities";
import { listHeldOrders } from "@/services/barbers/held-orders";
import { listRoster } from "@/services/barbers/roster";
import { getBarberSettings } from "@/services/barbers/settings";
import { startOfBusinessDay, endOfBusinessDay, fmtDay, todayBusinessDate } from "@/lib/barbers/dates";
import { db } from "@/db";
import { barberAuthorizedServices, locationServices } from "@/db/schema";
import { eq } from "drizzle-orm";
import LocationGate from "./_components/location-gate";
import RosterChecklist from "./_components/roster-checklist";
import ActivityEntryForm from "./_components/activity-entry-form";
import { listProducts } from "@/services/barbers/products";
import { getRegisterStatus } from "@/services/barbers/cash-register";
import Link from "next/link";
import { getAppointment } from "@/services/barbers/agenda";
import { CHARGEABLE } from "@/lib/barbers/agenda";

export const dynamic = "force-dynamic";

import { canUseLocation, requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";

export default async function BarbersLogPage({
  searchParams,
}: {
  searchParams: Promise<{ locationId?: string; appointment?: string }>;
}) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers"]);
  const [{ locationId, appointment: appointmentId }, tenant, t, user] = await Promise.all([
    searchParams,
    requireTenant(),
    getTranslations("barbers"),
    currentUser(),
  ]);

  // Idempotent (no-ops once the tenant has any payment method): guarantees this
  // page can never render with an empty payment-method picker, which would make
  // the entry form unsubmittable.
  await ensureDefaultPaymentMethods(tenant.id, user?.id ?? "system");

  const allLocations = await listLocations(tenant.id);
  // Only the locations this person may work at (Settings → people and roles).
  const activeLocations = allLocations.filter((l) => l.status === "active" && canUseLocation(me, l.id));
  // Someone limited to a single location never has to pick it.
  const selectedLocation = locationId
    ? activeLocations.find((l) => l.id === locationId) ?? null
    : me.locationIds !== null && activeLocations.length === 1
      ? activeLocations[0]
      : null;

  // No location chosen yet (or the remembered one is no longer valid) — show
  // the one-time picker instead of the entry form.
  if (!selectedLocation) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("log.title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("log.chooseLocationSubtitle")}</p>
        </div>
        <LocationGate locations={activeLocations} />
      </div>
    );
  }

  const today = todayBusinessDate();

  const [barbersAtLocation, allServices, allPaymentMethods, favoriteServices, roster, todaysActivities, priceRows, settings, allProducts, register, authorizedRows, heldOrders] = await Promise.all([
    listBarbersAtLocation(tenant.id, selectedLocation.id),
    listServices(tenant.id),
    listPaymentMethods(tenant.id),
    getMostUsedServicesAtLocation(tenant.id, selectedLocation.id),
    listRoster(tenant.id, selectedLocation.id, today),
    listActivities(tenant.id, {
      locationId: selectedLocation.id,
      dateFrom: startOfBusinessDay(today),
      dateTo: endOfBusinessDay(today),
    }),
    db.select().from(locationServices).where(eq(locationServices.tenantId, tenant.id)),
    getBarberSettings(tenant.id),
    listProducts(tenant.id),
    getRegisterStatus(tenant.id, selectedLocation.id, today),
    // Services each person may bill (none assigned = none, Brayan Dec 2026).
    db
      .select({ barberId: barberAuthorizedServices.barberId, serviceId: barberAuthorizedServices.serviceId })
      .from(barberAuthorizedServices)
      .where(eq(barberAuthorizedServices.tenantId, tenant.id)),
    listHeldOrders(tenant.id, selectedLocation.id),
  ]);
  // Who can receive a service on credit: every active person (professionals and staff).
  const colleagues = (await listBarbers(tenant.id))
    .filter((b) => b.status === "active")
    .map((b) => ({ id: b.id, name: `${b.firstName} ${b.lastName}`.trim() }));
  const openShift = register.shifts[0] ?? null;
  const registerHref = `/barbers/register?locationId=${selectedLocation.id}`;

  const activeServices = allServices.filter((s) => s.status === "active");
  const activePaymentMethods = allPaymentMethods.filter((m) => m.status === "active");
  const checkedInIds = new Set(roster.map((r) => r.barberId));
  // Charging an agenda appointment (Agenda §8): prefill the ticket; its
  // collaborator can be charged for even if not checked in today.
  const appointment = appointmentId ? await getAppointment(tenant.id, appointmentId) : null;
  const chargeable = appointment && appointment.locationId === selectedLocation.id && CHARGEABLE.includes(appointment.status) ? appointment : null;
  if (chargeable) checkedInIds.add(chargeable.barberId);
  const checkedInBarbers = barbersAtLocation.filter((b) => checkedInIds.has(b.id));

  const priceMap = priceRows
    .filter((p) => p.locationId === selectedLocation.id)
    .map((p) => ({ serviceId: p.serviceId, price: parseFloat(p.price) }));

  // Prefetch effective rates for DISPLAY ONLY, resolved server-side with the same
  // canonical rule logActivity uses — the form never submits these values.
  const rateMaps = await Promise.all(
    checkedInBarbers.map((b) => resolveEffectiveCommissionRates(tenant.id, b.id, activeServices))
  );
  const effectiveRateMap = checkedInBarbers.flatMap((b, i) =>
    Array.from(rateMaps[i].values()).map((r) => ({
      barberId: b.id,
      serviceId: r.serviceId,
      commissionRate: r.rate,
    }))
  );

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("log.title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("log.subtitle")}</p>
        </div>
        <LocationGate locations={activeLocations} current={selectedLocation} compact />
      </div>

      {/* The register only warns here (Brayan, Nov 2026): charging still works with it closed. */}
      {register.state === "closed" ? (
        <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          {t("register.banner.closed")}
          <Link href={registerHref} className="font-medium underline">{t("register.banner.open")}</Link>
        </p>
      ) : register.state === "closingPending" && openShift ? (
        <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {t("register.banner.pending", { n: openShift.shiftNumber, date: fmtDay(openShift.businessDate) })}
          <Link href={registerHref} className="font-medium underline">{t("register.banner.goClose")}</Link>
        </p>
      ) : openShift ? (
        <p className="text-xs text-zinc-500">
          {t("register.banner.openNow", { n: openShift.shiftNumber, name: openShift.cashierName })}{" "}
          <Link href={registerHref} className="underline">{t("register.banner.goTo")}</Link>
        </p>
      ) : null}

      <RosterChecklist
        locationId={selectedLocation.id}
        workDate={today}
        barbersAtLocation={barbersAtLocation}
        checkedInIds={Array.from(checkedInIds)}
      />

      {appointmentId && !chargeable && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          {t("log.appointmentNotChargeable")}
        </p>
      )}

      <ActivityEntryForm
        key={chargeable?.id ?? "ticket"}
        appointment={
          chargeable
            ? {
                id: chargeable.id,
                barberId: chargeable.barberId,
                clientId: chargeable.clientId,
                customerName: chargeable.customerName,
                startMinute: chargeable.startMinute,
                services: chargeable.services.map((s) => ({ serviceId: s.serviceId, price: s.price })),
              }
            : null
        }
        locationId={selectedLocation.id}
        barbers={checkedInBarbers}
        services={activeServices}
        paymentMethods={activePaymentMethods}
        favoriteServices={favoriteServices}
        priceMap={priceMap}
        effectiveRateMap={effectiveRateMap}
        authorized={authorizedRows}
        initialActivities={todaysActivities}
        heldOrders={heldOrders}
        ivaRate={settings.ivaRate}
        colleagues={colleagues}
        products={allProducts
          .filter((p) => p.status === "active")
          .map((p) => ({
            id: p.id,
            name: p.name,
            price: Number(p.price),
            commissionAmount: Number(p.commissionAmount),
            chargesIva: p.chargesIva,
          }))}
      />
    </div>
  );
}
