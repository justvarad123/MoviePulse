// Profitability Intelligence. All money is in ₹ crore unless a name says lakh.
//
// Box-office gross is not what a producer earns. The chain is:
//   gross  →  minus GST (entertainment tax)                         = net collections
//   net    →  distributor share (falls week by week, exhibitor keeps the rest)
//          →  minus distributor commission (if a third party distributes)
//          =  producer theatrical receipts
// Non-theatrical deals (OTT, satellite, music, overseas, brands) are entered as the amount
// the producer actually receives. Every assumption is editable per film.

export type Terms = {
  gstPct: number; // on the ticket price; 18% above ₹100, 12% at or below
  distributorSharePct: [number, number, number, number]; // % of net to distributor in week 1, 2, 3, 4+
  weekCurve: [number, number, number, number]; // share of lifetime gross earned in week 1, 2, 3, 4+
  distributorCommissionPct: number; // 0 when self-distributed
  lifetimeMultiple: { worst: number; expected: number; best: number }; // lifetime gross ÷ opening weekend
  avgTicketPrice: number; // ₹, used to turn bookings into gross
};

export const DEFAULT_TERMS: Terms = {
  gstPct: 18,
  distributorSharePct: [50, 42.5, 37.5, 30],
  weekCurve: [0.55, 0.25, 0.12, 0.08],
  distributorCommissionPct: 0,
  lifetimeMultiple: { worst: 2, expected: 2.8, best: 3.8 },
  avgTicketPrice: 200,
};

export const COST_CATEGORIES = ["Production", "Cast & crew", "Post-production", "Marketing (P&A)", "Distribution & prints", "Finance & interest", "Other"] as const;
export const REVENUE_KINDS = {
  ott: "OTT rights", satellite: "Satellite rights", music: "Music rights", overseas: "Overseas",
  brand: "Brand partnerships", dubbing: "Dubbing & remake rights", other: "Other",
} as const;
export type RevenueKind = keyof typeof REVENUE_KINDS;
export type RevenueStatus = "expected" | "signed" | "received";

export type CostLine = { category: string; label: string; plannedCr: number; actualCr: number | null };
export type RevenueLine = { kind: string; label: string; amountCr: number; status: RevenueStatus };

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Producer's share of each ₹1 of gross, across a typical run (week curve applied). */
export function producerShareOfGross(t: Terms): number {
  const net = 1 / (1 + t.gstPct / 100);
  const weighted = t.weekCurve.reduce((a, w, i) => a + w * (t.distributorSharePct[i] / 100), 0) / t.weekCurve.reduce((a, b) => a + b, 0);
  return net * weighted * (1 - t.distributorCommissionPct / 100);
}

/** Producer receipts for one day's gross, given how many days after release it is. */
export function producerReceiptsForDay(grossCr: number, daysSinceRelease: number, t: Terms): number {
  const week = Math.min(3, Math.max(0, Math.floor(daysSinceRelease / 7)));
  return (grossCr / (1 + t.gstPct / 100)) * (t.distributorSharePct[week] / 100) * (1 - t.distributorCommissionPct / 100);
}

/** A line counts at its actual cost once one is entered, otherwise at plan. */
export const lineCost = (l: CostLine) => (l.actualCr != null && l.actualCr > 0 ? l.actualCr : l.plannedCr);
export const totalInvestment = (costs: CostLine[]) => r2(costs.reduce((a, l) => a + lineCost(l), 0));
export const isMarketing = (category: string) => /marketing|p&a/i.test(category);

export function nonTheatrical(rev: RevenueLine[], committedOnly: boolean) {
  return r2(rev.filter((r) => !committedOnly || r.status !== "expected").reduce((a, r) => a + r.amountCr, 0));
}

export type Scenario = {
  key: "worst" | "expected" | "best";
  label: string;
  openingCr: number | null;
  lifetimeGrossCr: number | null;
  theatricalReceiptsCr: number | null;
  nonTheatricalCr: number;
  totalRevenueCr: number | null;
  profitCr: number | null;
  roiPct: number | null;
  marketingPerRupee: number | null; // revenue earned per ₹1 of marketing
};

/**
 * Worst / expected / best cases. Opening weekend comes from the forecast range (low, mid, high)
 * or from the producer's own expected lifetime gross if they enter one. The worst case only
 * counts non-theatrical deals that are signed or received.
 */
export function scenarios(input: {
  costs: CostLine[];
  revenue: RevenueLine[];
  terms: Terms;
  forecast: { low: number; high: number } | null;
  expectedLifetimeCr?: number | null;
}): Scenario[] {
  const { costs, revenue, terms, forecast } = input;
  const invest = totalInvestment(costs);
  const marketing = costs.filter((c) => isMarketing(c.category)).reduce((a, l) => a + lineCost(l), 0);
  const share = producerShareOfGross(terms);
  const mid = forecast ? (forecast.low + forecast.high) / 2 : null;
  const exp = input.expectedLifetimeCr ?? null;
  const defs = [
    { key: "worst", label: "Worst case", opening: forecast?.low ?? null, mult: terms.lifetimeMultiple.worst, lifetime: exp != null ? exp * 0.6 : null, committed: true },
    { key: "expected", label: "Expected case", opening: mid, mult: terms.lifetimeMultiple.expected, lifetime: exp, committed: false },
    { key: "best", label: "Best case", opening: forecast?.high ?? null, mult: terms.lifetimeMultiple.best, lifetime: exp != null ? exp * 1.5 : null, committed: false },
  ] as const;
  return defs.map((d) => {
    const lifetime = d.lifetime ?? (d.opening != null ? d.opening * d.mult : null);
    const theatrical = lifetime != null ? lifetime * share : null;
    const nt = nonTheatrical(revenue, d.committed);
    const total = theatrical != null ? theatrical + nt : null;
    const profit = total != null ? total - invest : null;
    return {
      key: d.key, label: d.label,
      openingCr: lifetime != null && d.lifetime != null ? null : d.opening != null ? r2(d.opening) : null,
      lifetimeGrossCr: lifetime != null ? r2(lifetime) : null,
      theatricalReceiptsCr: theatrical != null ? r2(theatrical) : null,
      nonTheatricalCr: nt,
      totalRevenueCr: total != null ? r2(total) : null,
      profitCr: profit != null ? r2(profit) : null,
      roiPct: profit != null && invest > 0 ? Math.round((profit / invest) * 100) : null,
      marketingPerRupee: total != null && marketing > 0 ? r2(total / marketing) : null,
    };
  });
}

/** Lifetime all-India gross the film needs to recover the whole investment. */
export function breakEven(costs: CostLine[], revenue: RevenueLine[], terms: Terms, committedOnly = true) {
  const invest = totalInvestment(costs);
  const nt = nonTheatrical(revenue, committedOnly);
  const share = producerShareOfGross(terms);
  const theatricalNeeded = Math.max(0, invest - nt);
  return {
    investmentCr: invest,
    recoveredByDealsCr: r2(Math.min(nt, invest)),
    recoveredByDealsPct: invest > 0 ? Math.round((Math.min(nt, invest) / invest) * 100) : 0,
    theatricalReceiptsNeededCr: r2(theatricalNeeded),
    grossNeededCr: r2(theatricalNeeded / share),
    producerSharePct: Math.round(share * 1000) / 10,
  };
}

/** Collections entered so far, turned into what has actually reached the producer. */
export function toDate(box: { day: string; grossCr: number }[], releaseDate: string | null, terms: Terms) {
  if (!releaseDate) return { grossCr: 0, receiptsCr: 0, days: 0 };
  const start = Date.parse(releaseDate + "T00:00:00Z");
  let gross = 0, receipts = 0;
  for (const b of box) {
    const d = Math.round((Date.parse(b.day + "T00:00:00Z") - start) / 86_400_000);
    if (d < 0) continue;
    gross += b.grossCr;
    receipts += producerReceiptsForDay(b.grossCr, d, terms);
  }
  return { grossCr: r2(gross), receiptsCr: r2(receipts), days: box.length };
}

/** The money waterfall for one lifetime gross figure, for the P&L chart. */
export function waterfall(lifetimeGrossCr: number, terms: Terms) {
  const net = lifetimeGrossCr / (1 + terms.gstPct / 100);
  const weighted = terms.weekCurve.reduce((a, w, i) => a + w * (terms.distributorSharePct[i] / 100), 0) / terms.weekCurve.reduce((a, b) => a + b, 0);
  const dist = net * weighted;
  const producer = dist * (1 - terms.distributorCommissionPct / 100);
  return [
    { label: "Gross", value: r2(lifetimeGrossCr) },
    { label: "GST", value: -r2(lifetimeGrossCr - net) },
    { label: "Exhibitors", value: -r2(net - dist) },
    { label: "Dist. commission", value: -r2(dist - producer) },
    { label: "Producer", value: r2(producer) },
  ].filter((s, i, all) => i === 0 || i === all.length - 1 || s.value !== 0);
}

/** Gross a set of bookings represents, and what the producer keeps from it. */
export function bookingsValue(bookings: number, terms: Terms) {
  const grossCr = (bookings * terms.avgTicketPrice) / 1e7;
  return { grossLakh: Math.round(grossCr * 100 * 100) / 100, producerLakh: Math.round(grossCr * producerShareOfGross(terms) * 100 * 100) / 100 };
}

export function parseTerms(raw: unknown): Terms {
  const t = (raw ?? {}) as Partial<Terms>;
  return {
    ...DEFAULT_TERMS, ...t,
    lifetimeMultiple: { ...DEFAULT_TERMS.lifetimeMultiple, ...(t.lifetimeMultiple ?? {}) },
    distributorSharePct: (t.distributorSharePct?.length === 4 ? t.distributorSharePct : DEFAULT_TERMS.distributorSharePct) as Terms["distributorSharePct"],
    weekCurve: (t.weekCurve?.length === 4 ? t.weekCurve : DEFAULT_TERMS.weekCurve) as Terms["weekCurve"],
  };
}
