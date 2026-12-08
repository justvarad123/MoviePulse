import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getFilmDetailCached as getFilmDetail } from "@/lib/queries";
import { getFinancials } from "@/lib/workspace";
import { nextActions } from "@/lib/nextActions";
import { scenarios } from "@/lib/analytics/finance";
import PulseChart from "@/components/app/PulseChart";
import { fmtCr, fmtViews } from "@/components/app/FilmTable";
import { ReactionCurve, SentimentBar, CityBars } from "@/components/charts";
import { GenerateIdeasForm, RefreshFilmForm, TrailerForm, BoxOfficeForm } from "@/components/app/forms";
import { deleteBoxOffice } from "@/app/actions/films";
import { fmtTime } from "@/lib/analytics/reaction";
import { PULSE_WEIGHTS } from "@/lib/analytics/scoring";
import { formatDay, istDay } from "@/lib/time";
import { env } from "@/lib/env";
import { cr, num } from "@/lib/format";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { monidEnabled } from "@/lib/sources/monid";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const d = await getFilmDetail(Number((await params).id) || 0);
  return { title: d ? `${d.film.title} — MoviePulse` : "MoviePulse" };
}

const PART_LABELS: Record<string, string> = {
  velocity: "View growth", reach: "Trailer reach", engagement: "Engagement", sentiment: "Comment sentiment", search: "Search interest", wiki: "Wikipedia interest",
};

export default async function FilmPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const d = await getFilmDetail(id);
  if (!d) notFound();
  const { film, latest, history, cities, languages, wikiThrough, reddit, reaction, box, opening, ideas } = d;
  const showReddit = monidEnabled() || !!reddit;
  const maxLang = Math.max(1, ...languages.map((l) => l.views7d));
  const isAdmin = user.role === "admin";
  const weekAgo = history.length > 7 ? history[history.length - 8] : null;
  const actions = await nextActions(user.id, id);
  const [top, ...more] = actions;
  const fin = await getFinancials(user.id, id);
  const forecast = latest?.forecastLowCr != null ? { low: latest.forecastLowCr, high: latest.forecastHighCr! } : null;
  const expected = fin.hasSetup ? scenarios({ costs: fin.costs, revenue: fin.revenue, terms: fin.terms, forecast, expectedLifetimeCr: fin.expectedLifetimeCr })[1] : null;
  const delta = latest && weekAgo ? latest.pulse - weekAgo.pulse : null;

  return (
    <>
      {top && (
        <div className="fr-next">
          <div className="fr-next-main">
            <small>✦ Next best move</small>
            <h2>{top.title}</h2>
            <p>{top.detail}</p>
            <Link href={top.href}>{top.cta} →</Link>
          </div>
          {more.length > 0 && (
            <div className="fr-next-more">
              <h3>Also worth doing</h3>
              {more.slice(0, 4).map((a) => (
                <Link key={a.title} href={a.href}><i className={a.tone === "warn" ? "is-warn" : a.tone === "good" ? "is-good" : ""} />{a.title}<span>›</span></Link>
              ))}
            </div>
          )}
        </div>
      )}

      <section className="mp-kpis" aria-label="Headline numbers">
        <div className="mp-kpi">
          <span className="mp-kpi-label">Buzz score</span>
          <span className="mp-kpi-value">{latest ? `${latest.pulse}/100` : "—"}</span>
          <span className={`mp-kpi-note ${delta != null ? (delta >= 0 ? "up" : "down") : ""}`}>{delta != null ? `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} this week` : "Pulse, updated daily"}</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Trailer views</span>
          <span className="mp-kpi-value">{fmtViews(latest?.trailerViews)}</span>
          <span className="mp-kpi-note">{latest?.trailerLikes != null ? `${fmtViews(latest.trailerLikes)} likes · ${fmtViews(latest.trailerComments)} comments` : "YouTube"}</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Opening weekend</span>
          <span className="mp-kpi-value">{fmtCr(latest?.forecastLowCr, latest?.forecastHighCr)}</span>
          <span className="mp-kpi-note">{latest?.forecastLowCr != null ? `Forecast, all-India gross` : "Needs trailer data"}</span>
        </div>
        <Link href={`/films/${id}/money`} className="mp-kpi" style={{ textDecoration: "none" }}>
          <span className="mp-kpi-label">Expected profit</span>
          <span className={`mp-kpi-value ${expected?.profitCr != null && expected.profitCr < 0 ? "app-neg" : ""}`}>{expected?.profitCr != null ? cr(expected.profitCr) : "—"}</span>
          <span className="mp-kpi-note">{expected ? (expected.roiPct != null ? `${expected.roiPct}% return` : "Needs a forecast") : "Add your budget →"}</span>
        </Link>
      </section>

      {!latest && (
        <p className="app-notice">
          No data collected for this film yet. {film.lastError ? `Last attempt: ${film.lastError}` : "It will appear after the next scheduled refresh."}
        </p>
      )}

      {latest && (
        <section className="mp-spot" aria-labelledby="buzz-h">
          <div className="mp-section-head">
            <h2 id="buzz-h">Buzz</h2>
            <p>How much people are watching, reacting to and searching for the film.</p>
          </div>
          <div className="mp-spot-grid app-grid-2-1">
            <div className="mp-panel">
              <h3>{history.length > 1 ? `Buzz over the last ${Math.min(history.length, 30)} days` : "Buzz over time"}</h3>
              <PulseChart points={history.slice(-30).map((s) => ({ day: s.day, pulse: s.pulse }))} />
              <details className="app-details">
                <summary>What makes up the score</summary>
                <CityBars suffix="" cities={Object.entries(latest.pulseParts).map(([k, v]) => ({ city: PART_LABELS[k] ?? k, share: v }))} />
                <p className="mp-note">Weights: {Object.entries(PULSE_WEIGHTS).map(([k, w]) => `${PART_LABELS[k].toLowerCase()} ${Math.round(w * 100)}%`).join(", ")}. A source with no data is left out and the others are re-weighted.</p>
              </details>
            </div>
            <div className="mp-panel">
              <h3>Where people are searching</h3>
              {cities.length ? (
                <CityBars suffix="" cities={cities.map((c) => ({ city: c.city, share: c.value }))} />
              ) : <p className="app-empty">Not enough search volume for a city breakdown yet.</p>}
              <p className="fr-source">Google Trends, last 7 days. Best effort: Google has no public Trends API yet.</p>
              <Link className="mp-bracket" href={`/films/${id}/markets`}>Find low-hype cities →</Link>
              <h3 style={{ marginTop: 6 }}>Comment mood</h3>
              {latest.sentimentPos != null ? (
                <SentimentBar positive={latest.sentimentPos} neutral={latest.sentimentNeu!} negative={latest.sentimentNeg!} />
              ) : <p className="app-empty">Comments may be turned off on the trailer.</p>}
            </div>
          </div>
        </section>
      )}

      {latest && (
        <section className="mp-campaign" aria-labelledby="lang-h">
          <div className="mp-section-head">
            <h2 id="lang-h">Interest by language</h2>
            <p>People reading about the film on Wikipedia, by language edition. A rising Telugu or Tamil page is an early sign the film is travelling beyond its home market.</p>
          </div>
          {languages.length ? (
            <>
              <ul className="fr-langs">
                {languages.map((l) => {
                  const change = l.prev7d > 0 ? Math.round(((l.views7d - l.prev7d) / l.prev7d) * 100) : null;
                  return (
                    <li key={l.lang}>
                      <a href={`https://${l.lang}.wikipedia.org/wiki/${encodeURIComponent(l.article.replaceAll(" ", "_"))}`} target="_blank" rel="noreferrer">{LANGUAGE_NAMES[l.lang] ?? l.lang.toUpperCase()}</a>
                      <span className="bar" role="img" aria-label={`${num(l.views7d)} views in 7 days`}><i style={{ width: `${Math.max(2, (l.views7d / maxLang) * 100)}%` }} /></span>
                      <span className="delta">{num(l.views7d)}{change != null ? ` · ${change >= 0 ? "▲" : "▼"}${Math.abs(change)}%` : ""}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="fr-source">Human pageviews, 7 days to {wikiThrough ? formatDay(wikiThrough) : "yesterday"}, vs the week before. Source: Wikimedia (CC0).</p>
            </>
          ) : (
            <p className="app-empty">{film.wikidataId ? "The film's Wikipedia pages have no views recorded yet." : "No Wikipedia article is linked to this film yet. New releases usually get one a few weeks before release."}</p>
          )}
        </section>
      )}

      {latest && showReddit && (
        <section className="mp-campaign" aria-labelledby="reddit-h">
          <div className="mp-section-head">
            <h2 id="reddit-h">On Reddit <span className="fr-beta">Beta</span></h2>
            <p>Posts about the film in the last month and how the comments on the busiest threads lean. Reddit skews urban and English-speaking, so read it next to YouTube, not instead of it.</p>
          </div>
          {reddit && reddit.posts > 0 ? (
            <div className="mp-spot-grid app-grid-2-1">
              <div className="mp-panel">
                <h3>Busiest threads</h3>
                <ul className="fr-threads">
                  {reddit.threads.map((t) => (
                    <li key={t.url || t.title}>
                      {t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.title}</a> : <span>{t.title}</span>}
                      <span className="meta">r/{t.subreddit} · {num(t.likes)} upvotes · {num(t.comments)} comments</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mp-panel">
                <h3>{num(reddit.posts)} posts · {num(reddit.comments)} comments</h3>
                {reddit.sentimentPos != null ? (
                  <>
                    <SentimentBar positive={reddit.sentimentPos} neutral={reddit.sentimentNeu!} negative={reddit.sentimentNeg!} />
                    <p className="mp-note">From {num(reddit.commentsSampled)} comments on the busiest threads.</p>
                  </>
                ) : <p className="app-empty">Not enough comments to read the mood yet.</p>}
                {reddit.subreddits.length > 0 && <p className="mp-note">Most active: {reddit.subreddits.map((s) => `r/${s.name}`).join(", ")}</p>}
              </div>
            </div>
          ) : (
            <p className="app-empty">{reddit ? "No Reddit posts about this film in the last month." : "Reddit chatter appears after the next daily refresh."}</p>
          )}
          <p className="fr-source">Public Reddit posts via Monid&apos;s free tier, updated daily{reddit ? ` (last ${formatDay(reddit.day)})` : ""}. Beta: not part of the buzz score.</p>
        </section>
      )}

      {reaction && (
        <section className="mp-trailer" aria-labelledby="trailer-h">
          <div className="mp-section-head">
            <h2 id="trailer-h">Best trailer moments</h2>
            <p>From {reaction.mentions} timestamps viewers wrote in YouTube comments. Great material for short promos.</p>
          </div>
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
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="camp-h">
        <div className="mp-section-head">
          <h2 id="camp-h">Campaign ideas</h2>
          <p>{d.ideasGeneratedAt ? `Drafted by Claude from this film's data on ${d.ideasGeneratedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}.` : "Quick ideas drafted by Claude from this film's buzz, cities, trailer moments and mood. For a full plan with budget, use Autopilot."}</p>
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

      {(box.length > 0 || isAdmin) && (
        <section className="mp-campaign" aria-labelledby="bo-h">
          <div className="mp-section-head">
            <h2 id="bo-h">Box office</h2>
            <p>All-India gross entered by admins. Opening-weekend actuals recalibrate every forecast.</p>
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
                    {isAdmin && <td><form action={deleteBoxOffice}><input type="hidden" name="id" value={b.id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="app-empty">No collections entered yet.</p>}
          {isAdmin && (
            <details className="fr-add">
              <summary>+ Add a day&apos;s collection</summary>
              <BoxOfficeForm filmId={film.id} defaultDay={film.releaseDate && film.releaseDate <= istDay() ? film.releaseDate : istDay()} />
            </details>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="mp-campaign" aria-labelledby="admin-h">
          <div className="mp-section-head">
            <h2 id="admin-h">Admin</h2>
            <p>Last refreshed {film.lastRefreshedAt ? film.lastRefreshedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "never"}.{film.lastError ? ` Notes: ${film.lastError}` : ""}</p>
          </div>
          <RefreshFilmForm filmId={film.id} />
          <details className="fr-add">
            <summary>Change trailer</summary>
            <TrailerForm filmId={film.id} current={film.trailerYoutubeId} />
          </details>
        </section>
      )}
    </>
  );
}
