import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listFilms, watchlistIds } from "@/lib/queries";
import Shell from "@/components/app/Shell";
import FilmTable from "@/components/app/FilmTable";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";

export const metadata = { title: "All releases — MoviePulse" };
export const dynamic = "force-dynamic";

export default async function ReleasesPage({ searchParams }: { searchParams: Promise<{ lang?: string; sort?: string }> }) {
  const user = await requireUser();
  const { lang, sort } = await searchParams;
  const all = await listFilms({ upcomingOnly: true });
  const langs = [...new Set(all.map((f) => f.language))].sort();
  let films = lang ? all.filter((f) => f.language === lang) : all;
  if (sort === "pulse") films = [...films].sort((a, b) => (b.latest?.pulse ?? -1) - (a.latest?.pulse ?? -1));
  const ids = new Set(await watchlistIds(user.id));
  const q = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ lang, sort, ...p }).filter(([, v]) => v) as [string, string][]).toString();
    return s ? `/releases?${s}` : "/releases";
  };

  return (
    <Shell active="releases">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Upcoming and recent theatrical releases in India</p>
        <h1>All releases</h1>
      </section>
      <section className="mp-slate">
        <div className="mp-section-head">
          <h2>{films.length} films</h2>
          <nav className="app-filters" aria-label="Filter">
            <Link href={q({ lang: undefined })} aria-current={!lang ? "true" : undefined} className="app-chip">All languages</Link>
            {langs.map((l) => (
              <Link key={l} href={q({ lang: l })} aria-current={lang === l ? "true" : undefined} className="app-chip">{LANGUAGE_NAMES[l] ?? l}</Link>
            ))}
            <Link href={q({ sort: sort === "pulse" ? undefined : "pulse" })} className="app-chip" aria-current={sort === "pulse" ? "true" : undefined}>
              Sort by Pulse
            </Link>
          </nav>
        </div>
        {films.length ? (
          <FilmTable films={films} watched={ids} canWatch />
        ) : (
          <p className="app-empty">
            No releases yet. {user.role === "admin" ? <>Run a refresh from <Link href="/admin">Admin</Link> to pull upcoming films from TMDB.</> : "An admin needs to run the first data refresh."}
          </p>
        )}
      </section>
    </Shell>
  );
}
