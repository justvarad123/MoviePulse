import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getFilmDetailCached } from "@/lib/queries";
import { releaseFilms, getCompetitorIds, getActivities, pulseHistories } from "@/lib/workspace";
import { suggestCompetitors, cityOverlap, activityImpact, patterns } from "@/lib/analytics/competitors";
import { audienceOverlap } from "@/lib/analytics/release";
import { CHANNELS } from "@/lib/analytics/optimizer";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import ActionForm from "@/components/app/ActionForm";
import { MultiLine, HBars } from "@/components/viz";
import { toggleCompetitor, logActivity, deleteActivity } from "@/app/actions/workspace";
import { fmtViews } from "@/components/app/FilmTable";
import { daysBetween, formatDay, istDay } from "@/lib/time";
import { signed } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Competitors — MoviePulse" };

export default async function CompetitorsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const me = (await getFilmDetailCached(id))!;
  const all = await releaseFilms();
  const self = all.find((f) => f.id === id) ?? { id, title: me.film.title, language: me.film.language, genres: me.film.genres, releaseDate: me.film.releaseDate, pulse: me.latest?.pulse ?? null, views: me.latest?.trailerViews ?? null };
  const chosenIds = await getCompetitorIds(user.id, id);
  const suggestions = suggestCompetitors(self, all, 8).filter((s) => !chosenIds.includes(s.film.id));
  const details = (await Promise.all(chosenIds.map((cid) => getFilmDetailCached(cid)))).filter((x) => !!x);
  const hist = await pulseHistories([id, ...chosenIds]);
  const acts = await getActivities(user.id, chosenIds);
  const impacts = activityImpact(acts, hist);
  const pats = patterns(impacts);
  const weekChange = (h: { pulse: number }[]) => (h.length > 7 ? h[h.length - 1].pulse - h[h.length - 8].pulse : null);
  const filmsOnChart = [{ d: me, strong: true }, ...details.map((d) => ({ d, strong: false }))];

  const rowFor = (d: NonNullable<typeof me>) => {
    const h = hist.get(d.film.id) ?? [];
    const l = d.latest;
    return {
      id: d.film.id, title: d.film.title, lang: LANGUAGE_NAMES[d.film.language] ?? d.film.language,
      release: d.film.releaseDate, apart: d.film.releaseDate && me.film.releaseDate ? daysBetween(me.film.releaseDate, d.film.releaseDate) : null,
      pulse: l?.pulse ?? null, change: weekChange(h), views: l?.trailerViews ?? null, velocity: l?.pulseParts?.velocity ?? null,
      er: l?.trailerViews ? ((l.trailerLikes ?? 0) + (l.trailerComments ?? 0)) / l.trailerViews : null,
      pos: l?.sentimentPos ?? null, search: l?.trendsIndex ?? null,
      cities: d.film.id === id ? null : cityOverlap(me.cities, d.cities),
      audience: d.film.id === id ? null : Math.round(audienceOverlap(me.film, d.film) / 1.3 * 100),
    };
  };
  const rows = [rowFor(me), ...details.map(rowFor)];

  return (
    <>
      <section className="mp-campaign" aria-labelledby="cmp-h">
        <div className="mp-section-head"><h2 id="cmp-h">Competing films</h2><p>Films fighting for the same audience in the same weeks: same language or genre, releasing close by.</p></div>
        {suggestions.length > 0 && (
          <div className="app-inline">
            <span className="app-muted">Suggested:</span>
            {suggestions.map((s) => (
              <form key={s.film.id} action={toggleCompetitor}>
                <input type="hidden" name="filmId" value={id} /><input type="hidden" name="competitorId" value={s.film.id} /><input type="hidden" name="on" value="1" />
                <button className="app-chip">+ {s.film.title} <small>&nbsp;{s.days}d apart</small></button>
              </form>
            ))}
          </div>
        )}
        {details.length === 0 ? <p className="app-empty">Add competitors above to compare them side by side.</p> : (
          <>
            <div className="app-scroll">
              <table className="app-table app-table-compact">
                <thead><tr><th scope="col">Film</th><th scope="col">Release</th><th scope="col" className="num">Pulse</th><th scope="col" className="num">7-day</th><th scope="col" className="num">Trailer views</th><th scope="col" className="num">Engagement</th><th scope="col" className="num">Positive</th><th scope="col" className="num">Search</th><th scope="col" className="num">Audience overlap</th><th scope="col" className="num">City overlap</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={r.id === id ? "is-total" : ""}>
                      <td>{r.id === id ? r.title : <Link href={`/films/${r.id}`}>{r.title}</Link>}<small>{r.lang}{r.id === id ? " · your film" : ""}</small></td>
                      <td>{formatDay(r.release)}{r.apart != null && r.id !== id && <small>{r.apart === 0 ? "same day" : `${Math.abs(r.apart)} days ${r.apart > 0 ? "after" : "before"}`}</small>}</td>
                      <td className="num">{r.pulse ?? "—"}</td>
                      <td className="num">{r.change != null ? signed(r.change) : "—"}</td>
                      <td className="num">{fmtViews(r.views)}</td>
                      <td className="num">{r.er != null ? `${(r.er * 100).toFixed(1)}%` : "—"}</td>
                      <td className="num">{r.pos != null ? `${r.pos}%` : "—"}</td>
                      <td className="num">{r.search ?? "—"}</td>
                      <td className="num">{r.audience != null ? `${r.audience}%` : ""}</td>
                      <td className="num">{r.cities != null ? `${r.cities}%` : r.id === id ? "" : "—"}</td>
                      <td>{r.id !== id && (
                        <form action={toggleCompetitor}><input type="hidden" name="filmId" value={id} /><input type="hidden" name="competitorId" value={r.id} /><input type="hidden" name="on" value="0" /><button className="mp-bracket app-linkbtn">Remove</button></form>
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mp-spot-grid app-grid-2-1" style={{ marginTop: 18 }}>
              <div className="mp-panel">
                <h3>Pulse, last 30 days</h3>
                <MultiLine series={filmsOnChart.map(({ d, strong }) => ({ name: d!.film.title, strong, points: (hist.get(d!.film.id) ?? []).slice(-30).map((p) => ({ day: p.day, v: p.pulse })) }))} />
              </div>
              <div className="mp-panel">
                <h3>Audience sentiment</h3>
                <HBars max={100} format={(v) => `${v}%`} rows={rows.filter((r) => r.pos != null).map((r) => ({ label: r.title, value: r.pos!, tone: r.id === id ? "red" : "ink" }))} />
                <p className="mp-note">Share of positive YouTube comments.</p>
              </div>
            </div>
          </>
        )}
      </section>

      {details.length > 0 && (
        <section className="mp-campaign" aria-labelledby="act-h">
          <div className="mp-section-head"><h2 id="act-h">Competitor campaigns</h2><p>Log promotional moves you see — a song launch, a creator collaboration, a city tour. MoviePulse checks what happened to their Pulse in the 3 days after.</p></div>
          {pats.length > 0 && (
            <div className="app-callout">
              <h3>Patterns so far</h3>
              <ul className="app-list">{pats.map((p) => <li key={p.channel}><b>{CHANNELS[p.channel as keyof typeof CHANNELS]?.label ?? p.channel}</b>: average Pulse {signed(p.avgLift)} after {p.n} move{p.n > 1 ? "s" : ""}.</li>)}</ul>
              <p className="mp-note">A signal of what resonates with similar audiences, not proof of cause.</p>
            </div>
          )}
          <details className="fr-add">
            <summary>+ Log a competitor move</summary>
            <ActionForm action={logActivity} submit="Log move" reset>
              <input type="hidden" name="filmId" value={id} />
              <label><span>Film</span><select name="competitorId">{details.map((d) => <option key={d!.film.id} value={d!.film.id}>{d!.film.title}</option>)}</select></label>
              <label className="app-narrow"><span>Day</span><input type="date" name="day" defaultValue={istDay()} required /></label>
              <label><span>Channel</span><select name="channel">{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}<option value="song">Song / music launch</option><option value="event">Event / city tour</option><option value="press">Press / interviews</option></select></label>
              <label className="app-wide"><span>What they did</span><input name="description" maxLength={300} required placeholder="Lead pair reel with 5 Telugu creators" /></label>
            </ActionForm>
          </details>
          {impacts.length > 0 && (
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Day</th><th scope="col">Film</th><th scope="col">Move</th><th scope="col" className="num">Pulse after 3 days</th><th scope="col"><span className="sr-only">Delete</span></th></tr></thead>
              <tbody>
                {impacts.map((a) => (
                  <tr key={a.id}>
                    <td>{formatDay(a.day)}</td>
                    <td>{details.find((d) => d!.film.id === a.filmId)?.film.title}</td>
                    <td>{a.description}<small>{CHANNELS[a.channel as keyof typeof CHANNELS]?.label ?? a.channel}</small></td>
                    <td className="num">{a.lift != null ? signed(a.lift) : "waiting for data"}</td>
                    <td><form action={deleteActivity}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="filmId" value={id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
