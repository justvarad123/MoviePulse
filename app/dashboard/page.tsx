import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listFilms, watchlistIds } from "@/lib/queries";
import Shell from "@/components/app/Shell";
import FilmTable, { fmtCr, fmtViews } from "@/components/app/FilmTable";
import { formatDay } from "@/lib/time";
import { getFinancials, getCampaigns } from "@/lib/workspace";
import { scenarios, breakEven } from "@/lib/analytics/finance";
import { cityOpportunities } from "@/lib/analytics/markets";
import { getFilmDetailCached } from "@/lib/queries";
import { cr, lakh } from "@/lib/format";

export const metadata = { title: "My slate — MoviePulse" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const ids = await watchlistIds(user.id);
  const films = await listFilms({ ids });
  const upcoming = films.filter((f) => f.daysToRelease == null || f.daysToRelease >= 0);
  const scored = films.filter((f) => f.latest);
  const riser = [...scored].filter((f) => f.pulseDelta != null).sort((a, b) => b.pulseDelta! - a.pulseDelta!)[0];
  const next = upcoming.find((f) => f.daysToRelease != null);
  const withForecast = upcoming.filter((f) => f.latest?.forecastLowCr != null);
  const totalLo = withForecast.reduce((a, f) => a + f.latest!.forecastLowCr!, 0);
  const totalHi = withForecast.reduce((a, f) => a + f.latest!.forecastHighCr!, 0);
  const views = scored.reduce((a, f) => a + (f.latest!.trailerViews ?? 0), 0);

  // Profit & opportunity view of the slate: this producer's own numbers for each film.
  const money = await Promise.all(films.map(async (f) => {
    const fin = await getFinancials(user.id, f.id);
    const forecast = f.latest?.forecastLowCr != null ? { low: f.latest.forecastLowCr, high: f.latest.forecastHighCr! } : null;
    const exp = fin.hasSetup ? scenarios({ costs: fin.costs, revenue: fin.revenue, terms: fin.terms, forecast, expectedLifetimeCr: fin.expectedLifetimeCr }).find((x) => x.key === "expected")! : null;
    const be = fin.hasSetup ? breakEven(fin.costs, fin.revenue, fin.terms) : null;
    const d = await getFilmDetailCached(f.id);
    const grow = d ? cityOpportunities({ language: f.language, panIndia: fin.panIndia, buzz: d.cities }).filter((m) => m.segment === "grow").slice(0, 3).map((m) => m.city) : [];
    const camps = await getCampaigns(user.id, f.id);
    return { f, exp, be, grow, spent: camps.reduce((a, c) => a + c.spentLakh, 0), clicks: camps.reduce((a, c) => a + c.clicks, 0) };
  }));
  const withMoney = money.filter((m) => m.be);
  const investment = withMoney.reduce((a, m) => a + m.be!.investmentCr, 0);
  const expProfit = withMoney.filter((m) => m.exp?.profitCr != null).reduce((a, m) => a + m.exp!.profitCr!, 0);
  const atRisk = withMoney.filter((m) => m.exp?.profitCr != null && m.exp.profitCr < 0);

  return (
    <Shell active="dashboard">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Signed in as {user.name}</p>
        <h1>My slate</h1>
      </section>

      {films.length === 0 ? (
        <section className="app-emptystate">
          <h2>You aren&apos;t tracking any films yet.</h2>
          <p>Pick the releases you care about and they&apos;ll appear here with their Pulse, trailer reaction and forecast.</p>
          <Link className="app-btn" href="/releases">Browse upcoming releases</Link>
        </section>
      ) : (
        <>
          <section className="mp-kpis" aria-label="Headline numbers">
            <div className="mp-kpi">
              <span className="mp-kpi-label">Slate opening forecast</span>
              <span className="mp-kpi-value">{withForecast.length ? fmtCr(totalLo, totalHi) : "—"}</span>
              <span className="mp-kpi-note">{withForecast.length} of {upcoming.length} upcoming films forecast</span>
            </div>
            <div className="mp-kpi">
              <span className="mp-kpi-label">Fastest riser this week</span>
              <span className="mp-kpi-value">{riser ? riser.title : "—"}</span>
              <span className="mp-kpi-note">{riser ? `Pulse ${riser.pulseDelta! >= 0 ? "▲" : "▼"} ${Math.abs(riser.pulseDelta!)}` : "Needs a week of data"}</span>
            </div>
            <div className="mp-kpi">
              <span className="mp-kpi-label">Next release</span>
              <span className="mp-kpi-value">{next ? `${next.daysToRelease} days` : "—"}</span>
              <span className="mp-kpi-note">{next ? `${next.title} · ${formatDay(next.releaseDate)}` : "No dated releases"}</span>
            </div>
            <div className="mp-kpi">
              <span className="mp-kpi-label">Trailer views tracked</span>
              <span className="mp-kpi-value">{fmtViews(views)}</span>
              <span className="mp-kpi-note">YouTube, across your slate</span>
            </div>
          </section>

          <section className="mp-slate" aria-labelledby="profit-h">
            <div className="mp-section-head">
              <h2 id="profit-h">Profit &amp; opportunity</h2>
              <p>Your own budgets and deals for each film, the expected profit, and the big markets where buzz is still low.</p>
            </div>
            {withMoney.length > 0 && (
              <p className="app-notice">
                {cr(investment, 1)} invested across {withMoney.length} film{withMoney.length === 1 ? "" : "s"} · expected profit <b className={expProfit < 0 ? "app-neg" : ""}>{cr(expProfit)}</b>
                {atRisk.length > 0 && <> · <span className="app-neg">{atRisk.length} below break-even in the expected case: {atRisk.map((m) => m.f.title).join(", ")}</span></>}
              </p>
            )}
            <div className="app-scroll">
              <table className="app-table app-table-compact">
                <thead><tr><th scope="col">Film</th><th scope="col" className="num">Investment</th><th scope="col" className="num">Break-even gross</th><th scope="col" className="num">Expected profit</th><th scope="col">Low-hype cities to grow</th><th scope="col" className="num">Campaign spend · clicks</th></tr></thead>
                <tbody>
                  {money.map((m) => (
                    <tr key={m.f.id}>
                      <td><Link href={`/films/${m.f.id}/money`}>{m.f.title}</Link></td>
                      <td className="num">{m.be ? cr(m.be.investmentCr) : <Link className="mp-bracket" href={`/films/${m.f.id}/money`}>Add budget</Link>}</td>
                      <td className="num">{m.be ? cr(m.be.grossNeededCr) : "—"}</td>
                      <td className={`num ${m.exp?.profitCr != null && m.exp.profitCr < 0 ? "app-neg" : ""}`}>{m.exp?.profitCr != null ? cr(m.exp.profitCr) : "—"}</td>
                      <td>{m.grow.length ? <Link href={`/films/${m.f.id}/markets`}>{m.grow.join(", ")}</Link> : <span className="app-muted">—</span>}</td>
                      <td className="num">{m.spent > 0 || m.clicks > 0 ? `${lakh(m.spent)} · ${m.clicks.toLocaleString("en-IN")}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mp-slate" aria-labelledby="slate-h">
            <div className="mp-section-head">
              <h2 id="slate-h">Release slate</h2>
              <p>Pulse is a 0–100 buzz score, refreshed daily. Select a film for its full breakdown.</p>
            </div>
            <FilmTable films={films} watched={new Set(ids)} canWatch />
          </section>
        </>
      )}
    </Shell>
  );
}
