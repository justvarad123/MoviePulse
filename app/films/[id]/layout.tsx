import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getFilmDetailCached, watchlistIds } from "@/lib/queries";
import Shell from "@/components/app/Shell";
import FilmTabs from "@/components/app/FilmTabs";
import { toggleWatch } from "@/app/actions/films";
import { LANGUAGE_NAMES, posterUrl } from "@/lib/sources/tmdb";
import { formatDay } from "@/lib/time";

export default async function FilmLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const d = await getFilmDetailCached(id);
  if (!d) notFound();
  const { film } = d;
  const watching = (await watchlistIds(user.id)).includes(film.id);
  const poster = posterUrl(film.posterPath, "w185");
  const days = d.daysToRelease;

  return (
    <Shell film={{ id: film.id, title: film.title }}>
      <header className="fr-filmhead">
        {poster ? <img src={poster} alt="" width={64} height={96} /> : <span className="fr-noposter" aria-hidden />}
        <div>
          <h1>{film.title}</h1>
          <p className="fr-filmhead-meta">{LANGUAGE_NAMES[film.language] ?? film.language}{film.genres.length ? ` · ${film.genres.join(", ")}` : ""} · {formatDay(film.releaseDate)}</p>
          <div className="fr-filmhead-actions">
            {days != null && <span className={`fr-pill ${days < 0 ? "is-muted" : ""}`}>{days > 0 ? `${days} days to release` : days === 0 ? "Releases today" : "In cinemas"}</span>}
            <form action={toggleWatch}>
              <input type="hidden" name="filmId" value={film.id} />
              <input type="hidden" name="on" value={watching ? "0" : "1"} />
              <button className={`app-chip ${watching ? "is-on" : ""}`} aria-pressed={watching}>{watching ? "✓ On my slate" : "+ Add to my slate"}</button>
            </form>
            {film.trailerYoutubeId && <a className="mp-bracket" href={`https://www.youtube.com/watch?v=${film.trailerYoutubeId}`} target="_blank" rel="noreferrer">Watch trailer ↗</a>}
          </div>
        </div>
      </header>
      <FilmTabs id={film.id} />
      {children}
    </Shell>
  );
}
