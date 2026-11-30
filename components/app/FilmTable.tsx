import Link from "next/link";
import type { FilmCard } from "@/lib/queries";
import { Sparkline } from "@/components/charts";
import { toggleWatch } from "@/app/actions/films";
import { LANGUAGE_NAMES, posterUrl } from "@/lib/sources/tmdb";
import { formatDay } from "@/lib/time";

const delta = (n: number | null) => (n == null ? "" : n > 0 ? `▲ ${n}` : n < 0 ? `▼ ${Math.abs(n)}` : "— 0");
const deltaClass = (n: number | null) => (n == null || n === 0 ? "flat" : n > 0 ? "up" : "down");

export const fmtCr = (lo: number | null | undefined, hi: number | null | undefined) =>
  lo == null || hi == null ? "—" : `₹${fmtNum(lo)}–${fmtNum(hi)} Cr`;
const fmtNum = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1));

export const fmtViews = (n: number | null | undefined) =>
  n == null ? "—" : n >= 1e7 ? `${(n / 1e6).toFixed(0)}M` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);

export default function FilmTable({ films, watched, canWatch }: { films: FilmCard[]; watched: Set<number>; canWatch: boolean }) {
  return (
    <table className="app-table stack">
      <thead>
        <tr>
          <th scope="col">Film</th>
          <th scope="col">Release</th>
          <th scope="col" className="num">Pulse</th>
          <th scope="col">14-day trend</th>
          <th scope="col" className="num">Trailer views</th>
          <th scope="col" className="num">Opening forecast</th>
          {canWatch && <th scope="col"><span className="sr-only">Watchlist</span></th>}
        </tr>
      </thead>
      <tbody>
        {films.map((f) => {
          const on = watched.has(f.id);
          const poster = posterUrl(f.posterPath, "w185");
          return (
            <tr key={f.id}>
              <td data-l="Film">
                <Link href={`/films/${f.id}`} className="app-film">
                  {poster ? <img src={poster} alt="" width={40} height={60} loading="lazy" /> : <span className="app-noposter" aria-hidden />}
                  <span>
                    <span className="app-film-title">{f.title}</span>
                    <span className="app-film-meta">{LANGUAGE_NAMES[f.language] ?? f.language}{f.genres.length ? ` · ${f.genres.slice(0, 2).join(", ")}` : ""}</span>
                  </span>
                </Link>
              </td>
              <td data-l="Release">
                {formatDay(f.releaseDate)}
                {f.daysToRelease != null && (
                  <small className="app-sub">{f.daysToRelease > 0 ? `in ${f.daysToRelease} days` : f.daysToRelease === 0 ? "today" : `${-f.daysToRelease} days ago`}</small>
                )}
              </td>
              <td data-l="Pulse" className="num">
                {f.latest ? <><b className="app-pulse">{f.latest.pulse}</b> <small className={deltaClass(f.pulseDelta)}>{delta(f.pulseDelta)}</small></> : <span className="app-muted">Pending</span>}
              </td>
              <td data-l="Trend">
                {f.pulseHistory.length >= 2 ? <Sparkline values={f.pulseHistory} label={`${f.title} Pulse trend`} /> : <span className="app-muted">—</span>}
              </td>
              <td data-l="Views" className="num">{fmtViews(f.latest?.trailerViews)}</td>
              <td data-l="Forecast" className="num">{fmtCr(f.latest?.forecastLowCr, f.latest?.forecastHighCr)}</td>
              {canWatch && (
                <td data-l="">
                  <form action={toggleWatch}>
                    <input type="hidden" name="filmId" value={f.id} />
                    <input type="hidden" name="on" value={on ? "0" : "1"} />
                    <button className={`app-chip ${on ? "is-on" : ""}`} type="submit" aria-pressed={on}>
                      {on ? "Tracking" : "Track"}
                    </button>
                  </form>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
