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
  const poster = posterUrl(film.posterPath, "w342");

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
      <FilmTabs id={film.id} />
      {children}
    </Shell>
  );
}
