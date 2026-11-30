import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listFilms, watchlistIds } from "@/lib/queries";
import Shell from "@/components/app/Shell";
import FilmTable, { fmtCr, fmtViews } from "@/components/app/FilmTable";
import { formatDay } from "@/lib/time";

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
