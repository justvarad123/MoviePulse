import Link from "next/link";
import { requireUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";
import { releaseFilms, filmWithMarkets } from "@/lib/workspace";
import { assessDate, suggestFridays, promoTimeline, HOLIDAYS, type DateAssessment } from "@/lib/analytics/release";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { ScoreDial } from "@/components/viz";
import { addDays, daysBetween, formatDay, istDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Release planner — MoviePulse" };

type SP = { film?: string; d1?: string; d2?: string; d3?: string; lang?: string; genre?: string };
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

function Assessment({ a, best }: { a: DateAssessment; best: boolean }) {
  return (
    <li>
      <span className="app-kicker">{a.weekday} {best && <span className="app-badge is-red">Most favourable</span>}</span>
      <h3>{formatDay(a.date)}</h3>
      <ScoreDial value={a.score} label="Release score" />
      <ul className="app-list">{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {a.clashes.length > 0 && <p className="mp-note">Within 10 days: {a.clashes.slice(0, 5).map((c) => c.film.title).join(", ")}{a.clashes.length > 5 ? ` +${a.clashes.length - 5}` : ""}</p>}
    </li>
  );
}

export default async function PlannerPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const films = await releaseFilms();
  const today = istDay();
  const filmId = Number(sp.film) || null;
  const film = filmId ? films.find((f) => f.id === filmId) ?? null : null;
  const subject = film ?? (sp.lang ? { id: undefined, language: sp.lang, genres: sp.genre ? [sp.genre] : [] } : null);
  const candidates = [sp.d1, sp.d2, sp.d3].filter(isDay) as string[];
  if (film?.releaseDate && !candidates.length) candidates.push(film.releaseDate);
  const assessed = subject ? candidates.map((d) => assessDate(subject, d, films)) : [];
  const bestScore = Math.max(...assessed.map((a) => a.score), -1);
  const suggestions = subject ? suggestFridays(subject, today, 16, films).slice(0, 4) : [];
  const fm = film ? await filmWithMarkets(user.id, film.id) : null;
  const plannedDate = assessed.length ? [...assessed].sort((a, b) => b.score - a.score)[0].date : film?.releaseDate ?? null;
  const timeline = fm && plannedDate
    ? promoTimeline(plannedDate, fm.markets.filter((m) => m.segment === "grow").map((m) => m.city), fm.markets.filter((m) => m.segment === "convert").map((m) => m.city))
    : [];

  // Release calendar: the next 12 Friday-to-Thursday weeks.
  const firstFri = addDays(today, (5 - new Date(today + "T00:00:00Z").getUTCDay() + 7) % 7);
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = addDays(firstFri, i * 7 - 3); // Tuesday before → catches Thursday/holiday openers
    const end = addDays(start, 6);
    return {
      fri: addDays(firstFri, i * 7),
      films: films.filter((f) => f.releaseDate && f.releaseDate >= start && f.releaseDate <= end),
      holidays: HOLIDAYS.filter((h) => h.day >= start && h.day <= end),
    };
  });
  const langs = [...new Set(films.map((f) => f.language))].sort();

  return (
    <Shell active="planner">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Release strategy advisor</p>
        <h1>Release planner</h1>
      </section>

      <section className="mp-campaign" aria-labelledby="pick-h">
        <div className="mp-section-head"><h2 id="pick-h">Compare release dates</h2><p>Scores weigh competing releases for the same audience (by language, genre and their Pulse), festivals in the opening window, screen crowding and season.</p></div>
        <form method="get" className="app-form app-form-row">
          <label className="app-grow"><span>Film</span>
            <select name="film" defaultValue={filmId ?? ""}>
              <option value="">— a film not in MoviePulse yet —</option>
              {films.filter((f) => !f.releaseDate || f.releaseDate >= addDays(today, -7)).map((f) => <option key={f.id} value={f.id}>{f.title} ({LANGUAGE_NAMES[f.language] ?? f.language})</option>)}
            </select>
          </label>
          <label><span>or language</span><select name="lang" defaultValue={sp.lang ?? ""}><option value="">—</option>{Object.entries(LANGUAGE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label><span>Genre</span><input name="genre" defaultValue={sp.genre ?? ""} placeholder="Action" /></label>
          <label className="app-narrow"><span>Date 1</span><input type="date" name="d1" defaultValue={sp.d1 ?? film?.releaseDate ?? ""} /></label>
          <label className="app-narrow"><span>Date 2</span><input type="date" name="d2" defaultValue={sp.d2 ?? ""} /></label>
          <label className="app-narrow"><span>Date 3</span><input type="date" name="d3" defaultValue={sp.d3 ?? ""} /></label>
          <button className="app-btn" type="submit">Compare</button>
        </form>

        {!subject ? <p className="app-empty">Pick a film, or a language for a film that isn&apos;t tracked yet.</p> : (
          <>
            {assessed.length > 0 && <ul className="app-cards">{assessed.map((a) => <Assessment key={a.date} a={a} best={assessed.length > 1 && a.score === bestScore} />)}</ul>}
            <h3 className="app-kicker" style={{ margin: "26px 0 12px" }}>Best Fridays in the next 16 weeks</h3>
            <ul className="app-cards">{suggestions.map((a) => <Assessment key={a.date} a={a} best={false} />)}</ul>
            <p className="mp-note">Competition only includes films MoviePulse tracks. Lunar festival dates are provisional and can move by a day; confirm before locking a date.</p>
          </>
        )}
      </section>

      {timeline.length > 0 && fm && (
        <section className="mp-campaign" aria-labelledby="tl-h">
          <div className="mp-section-head"><h2 id="tl-h">Regional promotion timeline</h2><p>For {fm.film.title} releasing {formatDay(plannedDate)}, focused on low-hype growth cities first and hot cities for conversion.</p></div>
          <ol className="app-timeline">
            {timeline.map((t) => <li key={t.offset} className={t.day < today ? "is-past" : ""}><b>{t.offset === 0 ? "Release" : t.offset < 0 ? `T${t.offset}` : `T+${t.offset}`}</b><span>{formatDay(t.day)}</span><span><b>{t.title}.</b> {t.detail}</span></li>)}
          </ol>
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="cal-h">
        <div className="mp-section-head"><h2 id="cal-h">Release calendar</h2><p>Tracked releases and festivals, week by week.</p></div>
        <table className="app-table app-table-compact">
          <thead><tr><th scope="col">Week of</th><th scope="col">Releases</th><th scope="col">Festivals</th></tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.fri}>
                <td>{formatDay(w.fri)}<small>{daysBetween(today, w.fri)} days away · {w.films.length} release{w.films.length === 1 ? "" : "s"}</small></td>
                <td>{w.films.length ? w.films.map((f) => <span key={f.id} style={{ display: "block" }}><Link href={`/films/${f.id}`}>{f.title}</Link> <span className="app-muted">{LANGUAGE_NAMES[f.language] ?? f.language}{f.pulse != null ? ` · Pulse ${f.pulse}` : ""}</span></span>) : <span className="app-muted">—</span>}</td>
                <td>{w.holidays.map((h) => <span key={h.day + h.name} style={{ display: "block" }}>{h.name} <span className="app-muted">{formatDay(h.day)}{h.provisional ? " · provisional" : ""}</span></span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Shell>
  );
}
