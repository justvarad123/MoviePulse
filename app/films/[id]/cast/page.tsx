import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { castHistory, castProfiles } from "@/lib/actorData";
import { castCities, castInsights, type ActorProfile } from "@/lib/analytics/actors";
import { audienceOverlap } from "@/lib/analytics/release";
import { getFilmDetail } from "@/lib/queries";
import { releaseFilms } from "@/lib/workspace";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { daysBetween, formatDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cast pull — MoviePulse" };

const lang = (l: string) => (l === "en" ? "English" : LANGUAGE_NAMES[l] ?? l.toUpperCase());
const num = (v: number) => v.toLocaleString("en-IN");
const ROLE = ["Lead", "Second lead", "Supporting", "Supporting", "Supporting"];

export default async function CastPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = Number((await params).id);
  const d = await getFilmDetail(id);
  if (!d) return null;
  const { film } = d;
  const profiles = await castProfiles(id);
  const history = await castHistory(id, profiles.map((p) => p.actorId));
  const cities = castCities(profiles, film.language);
  const insights = castInsights(profiles, cities, lang);
  const lead = profiles.find((p) => p.hasData) ?? null;

  // Actor-based release comparison: leads of overlapping releases within two weeks.
  const rivals: { title: string; filmId: number; daysApart: number; lead: ActorProfile }[] = [];
  if (film.releaseDate) {
    const others = (await releaseFilms()).filter((o) => o.id !== id && o.releaseDate && Math.abs(daysBetween(film.releaseDate!, o.releaseDate)) <= 14 && audienceOverlap(film, o) >= 0.35);
    for (const o of others.slice(0, 5)) {
      const ps = await castProfiles(o.id);
      const l = ps.find((p) => p.hasData);
      if (l) rivals.push({ title: o.title, filmId: o.id, daysApart: daysBetween(film.releaseDate!, o.releaseDate!), lead: l });
    }
  }

  return (
    <>
      <section className="mp-campaign" aria-labelledby="cast-h">
        <div className="mp-section-head">
          <h2 id="cast-h">Cast pull</h2>
          <p>Where the cast has a following, and how strong it is, from daily Wikipedia views of each actor&apos;s article in English and nine Indian languages. English views show overall star power; Indian-language views, adjusted for how many people read each edition, show regional following.</p>
        </div>
        {profiles.length === 0 ? (
          <p className="app-empty">No cast listed on TMDB for this film yet. It appears after the next daily refresh once TMDB has credits.</p>
        ) : (
          <>
            {insights.length > 0 && <ul className="fr-checklist" aria-label="What this means">{insights.map((i) => <li key={i.text}>{i.text}</li>)}</ul>}
            <div className="fr-citygrid">
              {profiles.map((p) => {
                const past = history.get(p.actorId) ?? [];
                return (
                  <article key={p.actorId} className="fr-citycard" aria-labelledby={`a-${p.actorId}`}>
                    <header>
                      <div>
                        <h3 id={`a-${p.actorId}`}>{p.name}</h3>
                        <span className="app-badge is-muted">{ROLE[p.billing] ?? "Supporting"}</span>
                        {p.character && <span className="fr-conf">as {p.character}</span>}
                      </div>
                      <div className="fr-pull" aria-label={`Star power ${p.starPower} of 100`}><b>{p.hasData ? p.starPower : "—"}</b><small>Star power</small></div>
                    </header>
                    {p.hasData ? (
                      <>
                        <p className="fr-meaning">{num(p.views30)} Wikipedia views in 30 days{p.momentumPct != null ? ` · ${p.momentumPct >= 0 ? "+" : ""}${p.momentumPct}% this week` : ""}</p>
                        {p.regional.length > 0 ? (
                          <ul className="fr-bars" aria-label={`${p.name}'s following by language`}>
                            {p.regional.slice(0, 5).map((r) => (
                              <li key={r.lang}><span>{lang(r.lang)}</span><span className="fr-bar"><span style={{ width: `${r.strength}%` }} /></span><b>{r.strength}</b></li>
                            ))}
                          </ul>
                        ) : <p className="mp-note">Only an English article: no regional-language following measured.</p>}
                      </>
                    ) : <p className="mp-note">No Wikipedia article found, so no following to measure.</p>}
                    {past.length > 0 && (
                      <>
                        <h4>Other films in MoviePulse</h4>
                        <ul className="fr-evidence">{past.map((f) => (
                          <li key={f.filmId}><Link href={`/films/${f.filmId}`}>{f.title}</Link> · {lang(f.language)}{f.releaseDate ? ` · ${formatDay(f.releaseDate)}` : ""}{f.pulse != null ? ` · Pulse ${f.pulse}` : ""}{f.openingCr != null ? ` · opening ₹${f.openingCr} cr` : ""}</li>
                        ))}</ul>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {cities.length > 0 && (
        <section className="mp-campaign" aria-labelledby="cc-h">
          <div className="mp-section-head">
            <h2 id="cc-h">Cast pull by city</h2>
            <p>How strongly the billed cast pulls in each city (lead counts most), next to how far the film&apos;s own language reaches there. Where the cast is strong but the language is weak, a cast-led, dubbed campaign can open the city. This feeds the <Link href={`/films/${id}/growth`}>Growth engine</Link>&apos;s interest score.</p>
          </div>
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">City</th><th scope="col" className="num">Cast pull</th><th scope="col" className="num">{lang(film.language)} reach</th><th scope="col">Read</th></tr></thead>
              <tbody>{cities.slice(0, 14).map((c) => (
                <tr key={c.city}>
                  <td>{c.city}<small>Tier {c.tier}</small></td>
                  <td className="num"><b>{c.pull}</b></td>
                  <td className="num">{Math.round(c.filmAffinity * 100)}%</td>
                  <td className="app-notes">{c.pull >= 55 && c.filmAffinity < 0.5 ? "Cast travels here: lead with the cast" : c.pull >= 55 ? "Home ground: cast and film both land" : c.pull < 25 ? "Cast little known: lead with the story" : "Some following"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      {lead && (
        <section className="mp-campaign" aria-labelledby="rv-h">
          <div className="mp-section-head">
            <h2 id="rv-h">Star power against nearby releases</h2>
            <p>Leads of releases within two weeks that share your audience. A stronger star in the same language is a reason to differentiate on story, or to look at the <Link href="/planner">Release planner</Link>.</p>
          </div>
          {rivals.length ? (
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Film</th><th scope="col">Lead</th><th scope="col" className="num">Star power</th><th scope="col">Strongest with</th></tr></thead>
              <tbody>
                <tr><td><b>{film.title}</b><small>Yours</small></td><td>{lead.name}</td><td className="num"><b>{lead.starPower}</b></td><td>{lead.regional[0] ? lang(lead.regional[0].lang) : "—"}</td></tr>
                {rivals.map((r) => (
                  <tr key={r.filmId}><td><Link href={`/films/${r.filmId}`}>{r.title}</Link><small>{r.daysApart === 0 ? "Same day" : r.daysApart > 0 ? `${r.daysApart} days later` : `${-r.daysApart} days earlier`}</small></td><td>{r.lead.name}</td><td className="num">{r.lead.starPower}{r.lead.starPower > lead.starPower + 10 ? " ▲" : ""}</td><td>{r.lead.regional[0] ? lang(r.lead.regional[0].lang) : "—"}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p className="app-empty">No overlapping releases with a measurable lead within two weeks.</p>}
        </section>
      )}
      <p className="mp-note">Wikipedia views are a public proxy for attention, not ticket-buying intent. Readership by language is approximated.</p>
    </>
  );
}
