import Link from "next/link";
import { desc, asc, sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import Shell from "@/components/app/Shell";
import { RefreshAllForm, AddFilmForm } from "@/components/app/forms";
import { setTracked, setRole } from "@/app/actions/films";
import { searchMovies, LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { formatDay } from "@/lib/time";

export const metadata = { title: "Admin — MoviePulse" };
export const dynamic = "force-dynamic";

const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await requireAdmin();
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);

  let results: Awaited<ReturnType<typeof searchMovies>> = [];
  let searchError: string | null = null;
  if (q) {
    try { results = await searchMovies(q); } catch (e) { searchError = e instanceof Error ? e.message : "Search failed"; }
  }
  const allFilms = await db.select().from(schema.films).orderBy(sql`${schema.films.releaseDate} desc nulls last`, asc(schema.films.title));
  const known = new Set(allFilms.map((f) => f.tmdbId));
  const runs = await db.select().from(schema.jobRuns).orderBy(desc(schema.jobRuns.startedAt)).limit(8);
  const users = await db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, createdAt: schema.users.createdAt })
    .from(schema.users).orderBy(asc(schema.users.createdAt));

  const sources = [
    ["TMDB", Boolean(env.TMDB_API_KEY), "Films, release dates, posters, trailers"],
    ["YouTube Data API", Boolean(env.YOUTUBE_API_KEY), "Trailer views, likes, comments"],
    ["Google Trends", env.TRENDS_ENABLED === "true", "Search interest and cities (unofficial, best effort)"],
    ["Wikipedia pageviews", env.WIKI_ENABLED === "true", "Interest by language edition (Wikidata + Wikimedia, free, no key)"],
    ["Instagram sign-in", Boolean(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET && env.TOKEN_ENCRYPTION_KEY), env.TOKEN_ENCRYPTION_KEY ? "Producers' own accounts: reach, views, audience cities" : "Needs TOKEN_ENCRYPTION_KEY, then INSTAGRAM_APP_ID/SECRET (or producers paste a token)"],
    ["Reddit via Monid (beta)", env.MONID_ENABLED === "true" && Boolean(env.MONID_API_KEY), env.MONID_ENABLED === "true" ? (env.MONID_API_KEY ? `Free tier, up to ${env.MONID_DAILY_CALLS} calls a day` : "MONID_ENABLED is on but MONID_API_KEY is missing") : "Off. Set MONID_ENABLED=true and MONID_API_KEY to turn on"],
    ["Claude API", Boolean(env.ANTHROPIC_API_KEY), `Campaign ideas (${env.ANTHROPIC_MODEL})`],
    ["Scheduled refresh", Boolean(env.CRON_SECRET), "Daily cron at /api/cron/refresh"],
  ] as const;

  return (
    <Shell active="admin">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Admin</p>
        <h1>Data and users</h1>
      </section>

      <section className="mp-kpis" aria-label="Data sources">
        {sources.map(([name, ok, what]) => (
          <div className="mp-kpi" key={name}>
            <span className="mp-kpi-label">{name}</span>
            <span className={`app-source ${ok ? "is-ok" : "is-off"}`}>{ok ? "Connected" : "Not configured"}</span>
            <span className="mp-kpi-note">{what}</span>
          </div>
        ))}
      </section>

      <section className="mp-slate" aria-labelledby="refresh-h">
        <div className="mp-section-head">
          <h2 id="refresh-h">Refresh</h2>
          <p>Pulls new upcoming releases from TMDB, then refreshes tracked films, least recently updated first.</p>
        </div>
        <RefreshAllForm />
        {runs.length > 0 && (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Run</th><th scope="col">Started</th><th scope="col">Status</th><th scope="col">Result</th></tr></thead>
            <tbody>
              {runs.map((r) => {
                const dt = r.detail as { refreshed?: number; remaining?: number; discovered?: string[]; failed?: unknown[]; error?: string; discoverError?: string };
                return (
                  <tr key={r.id}>
                    <td>#{r.id}</td>
                    <td>{when(r.startedAt)}</td>
                    <td><span className={`app-status-pill is-${r.status}`}>{r.status}</span></td>
                    <td>
                      {dt.error ?? [
                        dt.refreshed != null && `${dt.refreshed} refreshed`,
                        dt.remaining ? `${dt.remaining} left` : null,
                        dt.discovered?.length ? `${dt.discovered.length} new films` : null,
                        dt.failed?.length ? `${dt.failed.length} failed` : null,
                        dt.discoverError && `discovery: ${dt.discoverError}`,
                      ].filter(Boolean).join(" · ")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="mp-slate" aria-labelledby="add-h">
        <div className="mp-section-head">
          <h2 id="add-h">Add a film from TMDB</h2>
          <p>Upcoming Indian releases are added automatically. Use this for anything discovery missed.</p>
        </div>
        <form className="app-form app-form-row" role="search">
          <label className="app-grow"><span>Search TMDB</span><input name="q" defaultValue={q} placeholder="Film title" /></label>
          <button className="app-btn app-btn-ghost" type="submit">Search</button>
        </form>
        {searchError && <p className="app-error">{searchError}</p>}
        {q && !searchError && (
          results.length ? (
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Title</th><th scope="col">Language</th><th scope="col">Release</th><th scope="col"><span className="sr-only">Add</span></th></tr></thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.id}>
                    <td>{r.title}</td>
                    <td>{LANGUAGE_NAMES[r.original_language] ?? r.original_language}</td>
                    <td>{r.release_date ? formatDay(r.release_date) : "TBA"}</td>
                    <td>{known.has(r.id) ? <span className="app-muted">Already added</span> : <AddFilmForm tmdbId={r.id} title={r.title} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="app-empty">No matches for “{q}”.</p>
        )}
      </section>

      <section className="mp-slate" aria-labelledby="films-h">
        <div className="mp-section-head">
          <h2 id="films-h">Films ({allFilms.length})</h2>
          <p>Untracked films are hidden from users and skipped by the refresh.</p>
        </div>
        <table className="app-table app-table-compact stack">
          <thead><tr><th scope="col">Film</th><th scope="col">Release</th><th scope="col">Last refreshed</th><th scope="col">Notes</th><th scope="col">Tracked</th></tr></thead>
          <tbody>
            {allFilms.map((f) => (
              <tr key={f.id}>
                <td data-l="Film"><Link href={`/films/${f.id}`}>{f.title}</Link></td>
                <td data-l="Release">{formatDay(f.releaseDate)}</td>
                <td data-l="Refreshed">{when(f.lastRefreshedAt)}</td>
                <td data-l="Notes" className="app-notes">{f.lastError ?? ""}</td>
                <td data-l="Tracked">
                  <form action={setTracked}>
                    <input type="hidden" name="filmId" value={f.id} />
                    <input type="hidden" name="on" value={f.tracked ? "0" : "1"} />
                    <button className={`app-chip ${f.tracked ? "is-on" : ""}`} aria-pressed={f.tracked}>{f.tracked ? "Tracked" : "Hidden"}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mp-slate" aria-labelledby="users-h">
        <div className="mp-section-head">
          <h2 id="users-h">Users ({users.length})</h2>
          <p>Emails in ADMIN_EMAILS become admins automatically.</p>
        </div>
        <table className="app-table app-table-compact stack">
          <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Joined</th><th scope="col">Role</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td data-l="Name">{u.name}</td>
                <td data-l="Email">{u.email}</td>
                <td data-l="Joined">{when(u.createdAt)}</td>
                <td data-l="Role">
                  {u.id === me.id ? <span className="app-muted">admin (you)</span> : (
                    <form action={setRole}>
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="role" value={u.role === "admin" ? "producer" : "admin"} />
                      <button className={`app-chip ${u.role === "admin" ? "is-on" : ""}`}>{u.role === "admin" ? "Admin" : "Producer"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Shell>
  );
}
