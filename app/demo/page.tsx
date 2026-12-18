import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { DEMO_EMAIL, SHOTS, demoEnabled } from "@/lib/demo";
import { demoSignIn } from "@/app/actions/demo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recording console — MoviePulse demo", robots: { index: false } };

/** Recording console for the launch video. 404 everywhere except a DEMO_MODE deployment. */
export default async function DemoConsole() {
  if (!demoEnabled()) notFound();
  const user = await getCurrentUser();
  const films = await db.select({ id: schema.films.id, tmdbId: schema.films.tmdbId, title: schema.films.title }).from(schema.films)
    .where(inArray(schema.films.tmdbId, [9_000_001, 9_000_003]));
  const filmId = { hero: films.find((f) => f.tmdbId === 9_000_001)?.id, flop: films.find((f) => f.tmdbId === 9_000_003)?.id };
  const href = (s: (typeof SHOTS)[number]) => {
    const base = s.film ? `/films/${filmId[s.film]}${s.path ? `/${s.path}` : ""}` : s.path;
    return `${base}${s.anchor ? `#${s.anchor}` : ""}`;
  };
  return (
    <main className="theme-fresh" style={{ padding: 48, maxWidth: 960, margin: "0 auto" }}>
      <p className="mp-eyebrow">Demo deployment</p>
      <h1>Recording console</h1>
      <p className="mp-lede" style={{ margin: "8px 0 24px" }}>Fictional films and numbers for the launch video. Signed in as {user?.email === DEMO_EMAIL ? "the demo producer" : user ? user.email : "nobody"}.</p>
      {user?.email !== DEMO_EMAIL && <form action={demoSignIn}><button className="app-btn">Sign in as the demo producer</button></form>}
      {!films.length && <p className="app-error">No demo films. Run <code>scripts/seed-demo.mts</code>.</p>}
      <table className="app-table" style={{ marginTop: 24 }}>
        <thead><tr><th>Shot</th><th>Scene</th><th>What to capture</th><th className="num">Seconds</th><th /></tr></thead>
        <tbody>{SHOTS.map((s) => (
          <tr key={s.id}><td>{s.id}</td><td>{s.scene}</td><td>{s.action}</td><td className="num">{s.seconds}</td>
            <td><Link href={href(s)} className="mp-bracket">Open shot</Link></td></tr>
        ))}</tbody>
      </table>
      <p className="mp-note" style={{ marginTop: 16 }}>Hands-free capture: <code>npx tsx scripts/record-demo.mts</code> (Chrome, 1920×1080 at 2×).</p>
    </main>
  );
}
