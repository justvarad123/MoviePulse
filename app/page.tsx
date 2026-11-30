import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";

export const dynamic = "force-dynamic";

export default async function Landing() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <Shell>
      <section className="mp-hero">
        <p className="mp-hero-word" aria-hidden>Pulse</p>
        <div className="mp-hero-copy">
          <p className="mp-eyebrow">Hindi, Tamil, Telugu, Malayalam, Kannada, Marathi and more</p>
          <h1>Know which film is catching fire before Friday does.</h1>
          <p className="mp-lede">
            Live trailer reach, audience sentiment, city-level search interest and opening-weekend forecasts for upcoming Indian releases, refreshed every day.
          </p>
          <p className="app-cta">
            <Link className="app-btn" href="/signup">Create an account</Link>
            <Link className="mp-bracket" href="/login">Sign in</Link>
          </p>
        </div>
      </section>

      <section className="mp-kpis app-features" aria-label="What MoviePulse tracks">
        {[
          ["Pulse score", "A 0–100 buzz score from trailer view growth, reach, engagement, comment sentiment and Google search interest."],
          ["Trailer reaction", "The moments viewers call out by timestamp in YouTube comments, plotted across the trailer."],
          ["Where the buzz is", "Cities searching for the film most, from Google Trends."],
          ["Opening forecast", "An opening-weekend range that recalibrates as actual box-office numbers come in."],
        ].map(([t, d]) => (
          <div className="mp-kpi" key={t}>
            <span className="mp-kpi-label">{t}</span>
            <span className="app-feature-text">{d}</span>
          </div>
        ))}
      </section>
    </Shell>
  );
}
