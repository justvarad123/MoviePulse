import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getFilmDetail, watchlistIds } from "@/lib/queries";
import Shell from "@/components/app/Shell";
import PulseChart from "@/components/app/PulseChart";
import { fmtCr, fmtViews } from "@/components/app/FilmTable";
import { ReactionCurve, SentimentBar, CityBars } from "@/components/charts";
import { GenerateIdeasForm, RefreshFilmForm, TrailerForm, BoxOfficeForm } from "@/components/app/forms";
import { toggleWatch, deleteBoxOffice } from "@/app/actions/films";
import { LANGUAGE_NAMES, posterUrl } from "@/lib/sources/tmdb";
import { fmtTime } from "@/lib/analytics/reaction";
import { PULSE_WEIGHTS } from "@/lib/analytics/scoring";
import { formatDay, istDay } from "@/lib/time";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const d = await getFilmDetail(Number((await params).id) || 0);
  return { title: d ? `${d.film.title} — MoviePulse` : "MoviePulse" };
}

const PART_LABELS: Record<string, string> = {
  velocity: "View growth", reach: "Trailer reach", engagement: "Engagement", sentiment: "Comment sentiment", search: "Search interest",
};

export default async function FilmPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const d = await getFilmDetail(id);
  if (!d) notFound();
  const { film, latest, history, cities, reaction, box, opening, ideas } = d;
  const isAdmin = user.role === "admin";
  const watching = (await watchlistIds(user.id)).includes(film.id);
  const poster = posterUrl(film.posterPath, "w342");
  const weekAgo = history.length > 7 ? history[history.length - 8] : null;

  return (
    <Shell active="releases">
      <section className="mp-spot app-filmhead">
        <p className="mp-eyebrow">
          {LANGUAGE_NAMES[film.language] ?? film.language}{film.genres.length ? ` · ${film.genres.join(", ")}` : ""}
        </p>
        <div className="app-filmhead-row">
          {poster && <img className="app-poster" src={poster} alt={`${film.title} poster`} width={160} height={240} />}
          <div className="app-filmhead-text">
            <h1 className="app-filmtitle">{film.title}</h1>
            <p className="mp-spot-sub">
              {formatDay(film.releaseDate)}
              {d.daysToRelease != null && (d.daysToRelease > 0 ? ` · ${d.daysToRelease} days to go` : d.daysToRelease === 0 ? " · releases today" : " · released")}
            </p>
            {film.overview && <p className="app-overview">{film.overview}</p>}
            <div className="app-actions">
              <form action={toggleWatch}>
                <input type="hidden" name="filmId" value={film.id} />
                <input type="hidden" name="on" value={watching ? "0" : "1"} />
                <button className={`app-chip ${watching ? "is-on" : ""}`} aria-pressed={watching}>{watching ? "Tracking" : "Track this film"}</button>
              </form>
              {film.trailerYoutubeId && (
                <a className="mp-bracket" href={`https://www.youtube.com/watch?v=${film.trailerYoutubeId}`} target="_blank" rel="noreferrer">Watch trailer</a>
              )}
              <a className="mp-bracket" href={`https://www.themoviedb.org/movie/${film.tmdbId}`} target="_blank" rel="noreferrer">TMDB</a>
            </div>
          </div>
        </div>
      </section>

      <section className="mp-kpis" aria-label="Headline numbers">
        <div className="mp-kpi">
          <span className="mp-kpi-label">Pulse</span>
          <span className="mp-kpi-value">{latest ? latest.pulse : "—"}</span>
          <span className="mp-kpi-note">{latest && weekAgo ? `${latest.pulse - weekAgo.pulse >= 0 ? "▲" : "▼"} ${Math.abs(latest.pulse - weekAgo.pulse)} vs a week ago` : "0–100 buzz score"}</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Trailer views</span>
          <span className="mp-kpi-value">{fmtViews(latest?.trailerViews)}</span>
          <span className="mp-kpi-note">{latest?.trailerLikes != null ? `${fmtViews(latest.trailerLikes)} likes · ${fmtViews(latest.trailerComments)} comments` : "YouTube"}</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Opening weekend forecast</span>
          <span className="mp-kpi-value">{fmtCr(latest?.forecastLowCr, latest?.forecastHighCr)}</span>
          <span className="mp-kpi-note">
            {latest?.forecastLowCr != null ? `All-India gross · model v1, calibrated on ${latest.calibrationFilms} film${latest.calibrationFilms === 1 ? "" : "s"}` : "Needs trailer data"}
          </span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Search interest</span>
          <span className="mp-kpi-value">{latest?.trendsIndex ?? "—"}</span>
          <span className="mp-kpi-note">Google Trends India, 7 days (50 ≈ “box office”)</span>
        </div>
      </section>

      {!latest && (
        <p className="app-notice">
          No data collected for this film yet.{" "}
          {film.lastError ? `Last attempt: ${film.lastError}` : "It will appear after the next scheduled refresh."}
        </p>
      )}

      {latest && (
        <section className="mp-spot" aria-labelledby="pulse-h">
          <div className="mp-section-head">
            <h2 id="pulse-h">Pulse over time</h2>
            <p>Daily snapshots. Weights: {Object.entries(PULSE_WEIGHTS).map(([k, w]) => `${PART_LABELS[k].toLowerCase()} ${Math.round(w * 100)}%`).join(", ")}.</p>
          </div>
          <div className="mp-spot-grid app-grid-2-1">
            <div className="mp-panel">
              <h3>Pulse, last {Math.min(history.length, 30)} days</h3>
              <PulseChart points={history.slice(-30).map((s) => ({ day: s.day, pulse: s.pulse }))} />
            </div>
            <div className="mp-panel">
              <h3>What makes up today&apos;s score</h3>
              <CityBars suffix="" cities={Object.entries(latest.pulseParts).map(([k, v]) => ({ city: PART_LABELS[k] ?? k, share: v }))} />
              <p className="mp-note">Each part is scored 0–100. Missing sources are left out and the rest re-weighted.</p>
            </div>
          </div>
        </section>
      )}

      {latest && (
        <section className="mp-spot" aria-labelledby="aud-h">
          <div className="mp-section-head"><h2 id="aud-h">Audience</h2></div>
          <div className="mp-spot-grid app-grid-2">
            <div className="mp-panel">
              <h3>Comment sentiment</h3>
              {latest.sentimentPos != null ? (
                <>
                  <SentimentBar positive={latest.sentimentPos} neutral={latest.sentimentNeu!} negative={latest.sentimentNeg!} />
                  <p className="mp-note">{latest.commentsSampled} top YouTube comments, weighted by likes. Reads English, Hinglish and emoji.</p>
                </>
              ) : <p className="app-empty">No comments available (they may be turned off on the trailer).</p>}
            </div>
            <div className="mp-panel">
              <h3>Where the buzz is</h3>
              {cities.length ? (
                <>
                  <CityBars suffix="" cities={cities.map((c) => ({ city: c.city, share: c.value }))} />
                  <p className="mp-note">Google Trends search interest by city, top city = 100.</p>
                </>
              ) : <p className="app-empty">Not enough search volume for a city breakdown yet.</p>}
            </div>
          </div>
        </section>
      )}

      <section className="mp-trailer" aria-labelledby="trailer-h">
        <div className="mp-section-head">
          <h2 id="trailer-h">Trailer reaction</h2>
          <p>{reaction ? `Built from ${reaction.mentions} timestamps viewers wrote in YouTube comments.` : "Appears once enough viewers mention timestamps in the trailer's comments."}</p>
        </div>
        {reaction && (
          <div className="mp-trailer-body">
            <div className="mp-curve-wrap">
              <ReactionCurve values={reaction.curve} durationSec={reaction.durationSec}
                moments={reaction.moments.map((m) => ({ at: fmtTime(m.atSec), label: m.label, lift: `${m.share}%` }))} />
            </div>
            <ol className="mp-moments">
              {reaction.moments.map((m, i) => (
                <li key={m.atSec}>
                  <span className="mp-moment-n">{i + 1}</span>
                  <a className="mp-moment-at" href={`https://www.youtube.com/watch?v=${film.trailerYoutubeId}&t=${m.atSec}s`} target="_blank" rel="noreferrer">{fmtTime(m.atSec)}</a>
                  <span className="mp-moment-label">{m.label}</span>
                  <span className="mp-moment-lift" title="Share of all timestamp mentions">{m.share}%</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="camp-h">
        <div className="mp-section-head">
          <h2 id="camp-h">Campaign ideas</h2>
          <p>{d.ideasGeneratedAt ? `Generated by Claude from this film's data on ${d.ideasGeneratedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}.` : "Drafted by Claude from this film's Pulse, cities, trailer moments and sentiment."}</p>
        </div>
        {ideas.length > 0 && (
          <ul className="mp-ideas">
            {ideas.map((c) => (
              <li key={c.id} className="mp-idea">
                <span className="mp-idea-channel">{c.channel}</span>
                <p>{c.idea}</p>
                <dl>
                  <div><dt>Reach</dt><dd>{c.reach}</dd></div>
                  <div><dt>Cost</dt><dd>{c.cost}</dd></div>
                  <div><dt>Confidence</dt><dd className={`conf-${c.confidence.toLowerCase()}`}>{c.confidence}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        )}
        <GenerateIdeasForm filmId={film.id} hasIdeas={ideas.length > 0}
          disabledReason={!env.ANTHROPIC_API_KEY ? "Campaign ideas need an Anthropic API key (ANTHROPIC_API_KEY)." : !latest ? "Ideas can be generated once the film has data." : undefined} />
      </section>

      <section className="mp-campaign" aria-labelledby="bo-h">
        <div className="mp-section-head">
          <h2 id="bo-h">Box office</h2>
          <p>Actual all-India gross entered by admins. Opening-weekend actuals recalibrate every forecast.</p>
        </div>
        {opening && (
          <p className="app-notice">
            Opening weekend so far: <b>₹{opening.actual} Cr</b> over {opening.days} day{opening.days === 1 ? "" : "s"}
            {opening.forecast ? <> · forecast was {fmtCr(opening.forecast.low, opening.forecast.high)}</> : null}
          </p>
        )}
        {box.length > 0 ? (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Day</th><th scope="col" className="num">Gross (₹ Cr)</th><th scope="col">Note</th>{isAdmin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>
              {box.map((b) => (
                <tr key={b.id}>
                  <td>{formatDay(b.day)}</td>
                  <td className="num">{b.grossCr}</td>
                  <td>{b.note ?? ""}</td>
                  {isAdmin && (
                    <td>
                      <form action={deleteBoxOffice}><input type="hidden" name="id" value={b.id} /><button className="mp-bracket app-linkbtn">Delete</button></form>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="app-empty">No collections entered yet.</p>}
        {isAdmin && <BoxOfficeForm filmId={film.id} defaultDay={film.releaseDate && film.releaseDate <= istDay() ? film.releaseDate : istDay()} />}
      </section>

      {isAdmin && (
        <section className="mp-campaign" aria-labelledby="admin-h">
          <div className="mp-section-head">
            <h2 id="admin-h">Admin</h2>
            <p>Last refreshed {film.lastRefreshedAt ? film.lastRefreshedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "never"}.</p>
          </div>
          {film.lastError && <p className="app-notice">Notes from the last refresh: {film.lastError}</p>}
          <RefreshFilmForm filmId={film.id} />
          <TrailerForm filmId={film.id} current={film.trailerYoutubeId} />
          <p><Link className="mp-bracket" href="/admin">Back to admin</Link></p>
        </section>
      )}
    </Shell>
  );
}
