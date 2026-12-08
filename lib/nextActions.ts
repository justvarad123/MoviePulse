import "server-only";
import { filmWithMarkets, getFinancials, getCampaigns, getCompetitorIds, getTheatreStats } from "@/lib/workspace";
import { scenarios, breakEven } from "@/lib/analytics/finance";
import { cr } from "@/lib/format";

export type NextAction = { title: string; detail: string; href: string; cta: string; tone: "info" | "warn" | "good" };

/**
 * The few things that would most improve this film's result right now, most important first.
 * Each rule reads the producer's own data; nothing here is generic advice.
 */
export async function nextActions(userId: string, filmId: number): Promise<NextAction[]> {
  const fm = await filmWithMarkets(userId, filmId);
  if (!fm) return [];
  const base = `/films/${filmId}`;
  const out: NextAction[] = [];
  const fin = await getFinancials(userId, filmId);
  const camps = await getCampaigns(userId, filmId);
  const grow = fm.markets.filter((m) => m.segment === "grow").slice(0, 3);
  const days = fm.daysToRelease;

  if (!fin.hasSetup) {
    out.push({ title: "Add your budget to see if this film makes money", detail: "Enter production and marketing budgets. MoviePulse works out break-even and profit in three scenarios.", href: `${base}/money`, cta: "Add budget", tone: "info" });
  } else {
    const forecast = fm.latest?.forecastLowCr != null ? { low: fm.latest.forecastLowCr, high: fm.latest.forecastHighCr! } : null;
    const exp = scenarios({ costs: fin.costs, revenue: fin.revenue, terms: fin.terms, forecast, expectedLifetimeCr: fin.expectedLifetimeCr }).find((s) => s.key === "expected")!;
    const be = breakEven(fin.costs, fin.revenue, fin.terms);
    if (exp.profitCr != null && exp.profitCr < 0)
      out.push({ title: `Expected case loses ${cr(-exp.profitCr)}`, detail: `The film needs ${cr(be.grossNeededCr)} lifetime gross to break even; the forecast points to about ${cr(exp.lifetimeGrossCr)}. Lock more OTT, satellite or brand deals, or grow the audience in low-hype cities.`, href: `${base}/money`, cta: "See the numbers", tone: "warn" });
    else if (exp.profitCr != null)
      out.push({ title: `On track for ${cr(exp.profitCr)} profit`, detail: `${exp.roiPct}% return in the expected case. ${be.recoveredByDealsPct}% of the investment is already covered by signed deals.`, href: `${base}/money`, cta: "See scenarios", tone: "good" });
  }

  const growNames = grow.map((g) => g.city);
  const coveredCities = new Set(camps.map((c) => c.city));
  if (grow.length && !growNames.some((c) => coveredCities.has(c)))
    out.push({ title: `Build buzz in ${growNames.join(", ")}`, detail: "Big markets for this film where people aren't searching for it yet. This is where extra marketing money has the most room to grow ticket sales.", href: `${base}/playbook`, cta: "See what will pull them in", tone: "info" });

  const drafts = camps.filter((c) => c.status === "draft");
  if (drafts.length) out.push({ title: `Approve ${drafts.length} draft campaign${drafts.length > 1 ? "s" : ""}`, detail: "They're ready with tracking links but not part of the plan until you approve them.", href: `${base}/campaigns`, cta: "Review", tone: "info" });

  const noLink = camps.filter((c) => c.status !== "draft" && !c.destinationUrl);
  if (noLink.length) out.push({ title: `Add booking links to ${noLink.length} campaign${noLink.length > 1 ? "s" : ""}`, detail: "Without a destination, clicks can't be counted or turned into tickets.", href: `${base}/campaigns`, cta: "Add links", tone: "warn" });

  if (days != null && days <= 10 && days >= -14 && (await getTheatreStats(userId, filmId)).length === 0)
    out.push({ title: "Check screens against demand", detail: "Enter shows and occupancy by city to see where to ask for more screens.", href: `${base}/theatres`, cta: "Add theatre data", tone: "info" });

  if ((await getCompetitorIds(userId, filmId)).length === 0)
    out.push({ title: "Pick the films you're competing with", detail: "Compare buzz, sentiment and city overlap side by side.", href: `${base}/competitors`, cta: "Choose competitors", tone: "info" });

  if (!out.length) out.push({ title: "Everything's on track", detail: "Keep logging campaign results so the budget recommendations stay sharp.", href: `${base}/campaigns`, cta: "Open campaigns", tone: "good" });
  // Warnings first, then the rest in rule order.
  return [...out.filter((a) => a.tone === "warn"), ...out.filter((a) => a.tone !== "warn")];
}
