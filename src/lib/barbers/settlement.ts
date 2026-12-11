import Decimal from "decimal.js";

/**
 * THE settlement ("liquidación") engine for the Barbers module.
 *
 * Pure: no DB, no dates-from-the-clock, no I/O. The services layer loads the
 * fortnight's data and hands it in; everything here is deterministic and unit
 * tested (settlement.test.ts encodes the NOURA spec's acceptance cases).
 *
 * Money math uses decimal.js end to end — never JS floats — and nothing is
 * rounded until the very end, where each reported figure is rounded to céntimos
 * independently from the unrounded values (spec §6.9: display rounding must
 * never feed back into a total).
 *
 * Formula (spec §6 / Anexo C):
 *
 *   base (per line)   = priceCharged / (1 + ivaRate)
 *   serviceIncome     = Σ base × commissionRate
 *   cardFee           = Σ base × paymentMethodFeeRate      (0 for cash/SINPE)
 *   maintenance       = daysWorked × maintenanceDailyFee   (0 if exempt)
 *   expenses          = cardFee + maintenance + productCredit + vales
 *   net               = serviceIncome + addition − expenses
 *   ivaBase           = serviceIncome × ivaBaseRate + addition − expenses
 *   iva               = max(0, ivaBase) × ivaRate
 *   invoice           = max(0, net) + (ivaInformative ? 0 : iva)
 *   transfer          = invoice + tips
 *   netBillable       = max(0, net)     ("neto facturable": feeds IVA and invoice)
 *   shortfall         = max(0, −net)    ("saldo pendiente": expenses the fortnight
 *                                        couldn't cover, kept apart, never netted
 *                                        against anyone's invoice)
 *
 * Invariant checked before closing (Brayan, Dec 2026):
 *   invoice + nonInvoiced = netBillable + ivaPaid, per row and in total.
 *
 * With the default ivaBaseRate of 1, ivaBase equals net. Per-barber variations
 * (Maicol's 50% IVA base, Jorge's informative-only IVA, Imara's fixed addition,
 * maintenance exemptions) are plain profile fields, not special-cased names.
 */

export type DecimalLike = Decimal.Value;

export type SettlementSettings = {
  ivaRate: DecimalLike; // 0.13
  maintenanceDailyFee: DecimalLike; // 1000
  /**
   * Card fee basis. false (spec §6.5): fee rate × price without IVA. true: fee
   * rate × the price actually charged, IVA included — what NOURA's accountant
   * applies in practice (verified against the 1–15 Nov 2026 slips).
   */
  cardFeeOnGross?: boolean;
};

export type BarberSettlementProfile = {
  appliesMaintenance: boolean;
  ivaBaseRate: DecimalLike; // 1 normally; 0.5 for Maicol
  ivaInformative: boolean; // true for Jorge: IVA shown but not paid
  fortnightlyAddition: DecimalLike; // e.g. Imara's ₡20,000 cleaning; IVA-bearing
  /** Shortfall goes to a salary deduction, not a carried balance (Brayan, CA 10). */
  shortfallToSalary?: boolean;
};

export type SettlementLine = {
  /** Business date of the service (Costa Rica calendar day), YYYY-MM-DD. */
  date: string;
  priceCharged: DecimalLike; // IVA-inclusive amount actually collected
  commissionRate: DecimalLike; // 0.5 = 50%
  paymentMethodFeeRate: DecimalLike; // 0.065 for card, 0 otherwise
  /**
   * "service" (default): a normal paid service.
   * "courtesy" (§8.7): customer didn't pay, the salon covers it; normal
   *   commission, no card fee, counts as a worked day.
   * "warranty" (§8.8): a redo of another service, customer doesn't pay again;
   *   commission at this barber's rate on the original price, no card fee.
   * Voided services (§8.10) are simply not passed in.
   */
  kind?: "service" | "courtesy" | "warranty";
};

/** The original service of a warranty redo done by someone else (§8.8). */
export type WarrantyClawback = {
  priceCharged: DecimalLike;
  commissionRate: DecimalLike; // the original barber's snapshotted rate
};

export type BarberSettlementInput = {
  profile: BarberSettlementProfile;
  lines: SettlementLine[];
  vales: DecimalLike[];
  productCredit: DecimalLike[];
  tips: DecimalLike[];
  /**
   * Unpaid balance carried in from the previous (closed) fortnight — its
   * shortfall. Deducted like a vale. Omitted/0 when there's nothing owed.
   */
  carryOver?: DecimalLike;
  /**
   * Services of this barber that a colleague redid under warranty in this
   * period: the commission they earned on each is taken back (§8.8, CA 16).
   */
  warrantyClawbacks?: WarrantyClawback[];
  /**
   * Services this barber received from a colleague, at the full price a
   * customer pays, IVA included (§8.2). Deducted like other expenses.
   */
  servicesReceived?: DecimalLike[];
};

/** Services grouped by commission rate — the "mixtos" report (§10.3). */
export type RateBreakdown = {
  rate: number; // 0.5, 0.6, 0.65…
  count: number;
  grossCharged: number; // IVA included
  income: number; // commission on the IVA-free base
};

export type BarberSettlement = {
  serviceCount: number;
  daysWorked: number;
  grossCharged: number; // Σ priceCharged, IVA included
  serviceIncome: number; // "Total de ingresos por servicios antes del IVA"
  addition: number;
  /** Services paid by card that carry the fee (price or base, per settings): the receipt shows base × rate. */
  cardBase: number;
  cardFee: number;
  maintenance: number;
  productCredit: number;
  vales: number;
  carryOver: number; // previous fortnight's shortfall, deducted now
  warrantyClawback: number; // commission taken back for services a colleague redid
  servicesReceived: number; // services received from colleagues, deducted (§8.2)
  totalExpenses: number;
  /** "Neto calculado": can be negative; a control figure, never summed with invoices. */
  net: number;
  /** "Neto facturable" = max(0, net): what IVA and the invoice are based on. */
  netBillable: number;
  ivaBase: number;
  iva: number;
  ivaPaid: number; // iva, or 0 when informative
  ivaInformative: boolean;
  invoice: number; // electronic invoice amount: invoiced net + IVA paid
  nonInvoiced: number; // net paid outside the invoice (IVA base below 100%)
  /**
   * Only for an IVA base below 100 % (Maicol): the IVA-bearing part of the
   * income ("50 % gravable") that all deductions come off; nonInvoiced is then
   * the complement. Missing in snapshots closed before Dec 2026.
   */
  taxableIncome?: number;
  tips: number;
  transfer: number;
  shortfall: number;
  shortfallToSalary: boolean;
  byRate: RateBreakdown[];
};

const ZERO = new Decimal(0);
const ONE = new Decimal(1);

function sum(values: DecimalLike[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(v), ZERO);
}

function cents(d: Decimal): number {
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** IVA-exclusive base of an IVA-inclusive amount. Unrounded. */
export function baseWithoutIva(priceCharged: DecimalLike, ivaRate: DecimalLike): Decimal {
  return new Decimal(priceCharged).div(ONE.plus(ivaRate));
}

/**
 * Commission earned on one service line, before any expenses: base × rate.
 * This is the per-line figure stored on barber_activities.commission_amount
 * (rounded to céntimos for display); settlements always recompute from the
 * raw line fields rather than summing stored rounded values.
 */
export function lineCommission(
  priceCharged: DecimalLike,
  commissionRate: DecimalLike,
  ivaRate: DecimalLike
): Decimal {
  return baseWithoutIva(priceCharged, ivaRate).times(commissionRate);
}

export function computeBarberSettlement(
  input: BarberSettlementInput,
  settings: SettlementSettings
): BarberSettlement {
  const { profile } = input;
  const ivaRate = new Decimal(settings.ivaRate);

  let grossCharged = ZERO;
  let serviceIncome = ZERO;
  let cardFee = ZERO;
  let cardBase = ZERO;
  const days = new Set<string>();
  const rates = new Map<string, { rate: Decimal; count: number; gross: Decimal; income: Decimal }>();

  for (const line of input.lines) {
    const base = baseWithoutIva(line.priceCharged, ivaRate);
    const income = base.times(line.commissionRate);
    grossCharged = grossCharged.plus(line.priceCharged);
    serviceIncome = serviceIncome.plus(income);
    // Only a service the customer actually paid by card carries the card fee.
    if ((line.kind ?? "service") === "service") {
      const feeBase = settings.cardFeeOnGross ? new Decimal(line.priceCharged) : base;
      cardFee = cardFee.plus(feeBase.times(line.paymentMethodFeeRate));
      if (new Decimal(line.paymentMethodFeeRate).gt(0)) cardBase = cardBase.plus(feeBase);
    }
    // Courtesies and redos count too: a day with any registered service (§6.6).
    days.add(line.date);

    const rate = new Decimal(line.commissionRate);
    const key = rate.toString();
    const bucket = rates.get(key) ?? { rate, count: 0, gross: ZERO, income: ZERO };
    bucket.count += 1;
    bucket.gross = bucket.gross.plus(line.priceCharged);
    bucket.income = bucket.income.plus(income);
    rates.set(key, bucket);
  }

  const warrantyClawback = (input.warrantyClawbacks ?? []).reduce<Decimal>(
    (acc, w) => acc.plus(lineCommission(w.priceCharged, w.commissionRate, ivaRate)),
    ZERO
  );

  // A day counts once no matter how many services were done that day, and only
  // days with at least one registered service count (spec §6.6, CA 04/05).
  const daysWorked = days.size;
  const maintenance = profile.appliesMaintenance
    ? new Decimal(settings.maintenanceDailyFee).times(daysWorked)
    : ZERO;

  const productCredit = sum(input.productCredit);
  const vales = sum(input.vales);
  const tips = sum(input.tips);
  const addition = new Decimal(profile.fortnightlyAddition);

  const carryOver = new Decimal(input.carryOver ?? 0);

  const servicesReceived = sum(input.servicesReceived ?? []);

  const totalExpenses = cardFee
    .plus(maintenance)
    .plus(productCredit)
    .plus(servicesReceived)
    .plus(vales)
    .plus(carryOver)
    .plus(warrantyClawback);
  const net = serviceIncome.plus(addition).minus(totalExpenses);
  const ivaBase = serviceIncome.times(profile.ivaBaseRate).plus(addition).minus(totalExpenses);
  const iva = Decimal.max(ZERO, ivaBase).times(ivaRate);
  const ivaPaid = profile.ivaInformative ? ZERO : iva;
  // Only the IVA-bearing part of the net goes on the electronic invoice. With
  // an IVA base below 100% (Maicol), the rest of the net is paid outside the
  // invoice — how the accountant settles it (invoice ₡229,639.39 + ₡251,017.70
  // paid apart = ₡480,657.09 for 1–15 Nov 2026). For everyone else
  // ivaBase = net, so nonInvoiced is 0.
  const payableNet = Decimal.max(ZERO, net);
  const invoicedNet = Decimal.max(ZERO, Decimal.min(payableNet, ivaBase));
  const shortfall = Decimal.max(ZERO, net.neg());
  // Reported figures are rounded to céntimos. Each part (invoiced net, outside
  // the invoice) is rounded on its own, the way the accountant does it (Maicol,
  // 16–30 Nov 2026: ₡214,041.90 + complement ₡261,946.90 = transfer
  // ₡503,814.25), and the billable net is their sum, so that, as printed,
  // invoice + outside invoice = billable net + IVA paid exactly (Brayan, Dec
  // 2026: the difference must be ₡0.00 per row and in total).
  const invoicedNetR = cents(invoicedNet);
  const nonInvoicedR = new Decimal(cents(payableNet.minus(invoicedNet)));
  const netBillableR = new Decimal(invoicedNetR).plus(nonInvoicedR).toNumber();
  const ivaPaidR = cents(ivaPaid);
  const invoiceR = new Decimal(invoicedNetR).plus(ivaPaidR);
  const transferR = invoiceR.plus(nonInvoicedR).plus(cents(tips));

  return {
    serviceCount: input.lines.length,
    daysWorked,
    grossCharged: cents(grossCharged),
    serviceIncome: cents(serviceIncome),
    addition: cents(addition),
    cardBase: cents(cardBase),
    cardFee: cents(cardFee),
    maintenance: cents(maintenance),
    productCredit: cents(productCredit),
    vales: cents(vales),
    carryOver: cents(carryOver),
    warrantyClawback: cents(warrantyClawback),
    servicesReceived: cents(servicesReceived),
    totalExpenses: cents(totalExpenses),
    net: cents(net),
    netBillable: netBillableR,
    ivaBase: cents(ivaBase),
    iva: cents(iva),
    ivaPaid: ivaPaidR,
    ivaInformative: profile.ivaInformative,
    invoice: invoiceR.toNumber(),
    nonInvoiced: nonInvoicedR.toNumber(),
    ...(new Decimal(profile.ivaBaseRate).lt(ONE)
      ? { taxableIncome: cents(serviceIncome.times(profile.ivaBaseRate).plus(addition)) }
      : {}),
    tips: cents(tips),
    transfer: transferR.toNumber(),
    shortfall: cents(shortfall),
    shortfallToSalary: profile.shortfallToSalary ?? false,
    byRate: [...rates.values()]
      .sort((a, b) => a.rate.comparedTo(b.rate))
      .map((b) => ({ rate: b.rate.toNumber(), count: b.count, grossCharged: cents(b.gross), income: cents(b.income) })),
  };
}

// ── Fortnight periods ─────────────────────────────────────────────────────────

export type Fortnight = {
  year: number;
  month: number; // 1-12
  half: 1 | 2;
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Spec §3.1: first fortnight is days 1–15, second is 16–end of month. */
export function fortnightRange(year: number, month: number, half: 1 | 2): Fortnight {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ym = `${year}-${pad2(month)}`;
  return half === 1
    ? { year, month, half, from: `${ym}-01`, to: `${ym}-15` }
    : { year, month, half, from: `${ym}-16`, to: `${ym}-${pad2(lastDay)}` };
}

/** The fortnight containing a YYYY-MM-DD date. */
export function fortnightOf(dateStr: string): Fortnight {
  const [y, m, d] = dateStr.split("-").map(Number);
  return fortnightRange(y, m, d <= 15 ? 1 : 2);
}

/** URL/DB key for a fortnight: "YYYY-MM-H", e.g. "2026-10-2". */
export function fortnightKey(f: Fortnight): string {
  return `${f.year}-${pad2(f.month)}-${f.half}`;
}

/** Inverse of fortnightKey; null for anything malformed. */
export function parseFortnightKey(key: string | null | undefined): Fortnight | null {
  const m = key ? /^(\d{4})-(\d{2})-([12])$/.exec(key) : null;
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? fortnightRange(Number(m[1]), month, Number(m[3]) as 1 | 2) : null;
}

/** The next (step 1) or previous (step -1) fortnight. */
export function shiftFortnight(f: Fortnight, step: 1 | -1): Fortnight {
  if (step === 1) {
    if (f.half === 1) return fortnightRange(f.year, f.month, 2);
    return f.month === 12 ? fortnightRange(f.year + 1, 1, 1) : fortnightRange(f.year, f.month + 1, 1);
  }
  if (f.half === 2) return fortnightRange(f.year, f.month, 1);
  return f.month === 1 ? fortnightRange(f.year - 1, 12, 2) : fortnightRange(f.year, f.month - 1, 2);
}
