import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";

export const dynamic = "force-dynamic";

const FEATURES = [
  ["₹", "Know if it makes money", "Break-even, profit scenarios and every rupee from box-office gross to producer receipts."],
  ["📍", "Find low-hype cities", "Big markets where nobody is searching for your film yet: where extra spend grows sales most."],
  ["🎯", "Spend the budget smarter", "Channel and city splits that learn from your own campaign results."],
  ["🎟", "Follow people to the ticket", "Tracked booking links show which campaigns and cities actually convert."],
  ["📅", "Pick the right Friday", "Release dates scored on clashes, festivals and screen crowding."],
  ["✦", "Plan it in one click", "Autopilot drafts the whole plan. Nothing goes live until you approve."],
];

export default async function Landing() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <Shell>
      <section className="fr-hero">
        <span className="fr-pill">For producers, filmmakers and distributors</span>
        <h1>Market your film where it <em>can still grow</em>, and know if it will make money.</h1>
        <p>MoviePulse tracks every Indian release daily, shows where buzz is low but the audience is big, and helps you spend each marketing rupee where it sells tickets.</p>
        <div className="app-inline">
          <Link className="app-btn" href="/signup">Get started free</Link>
          <Link className="app-btn app-btn-ghost" href="/login">Sign in</Link>
        </div>
      </section>
      <section className="fr-features" aria-label="What MoviePulse does">
        {FEATURES.map(([icon, t, d]) => (
          <div key={t}><i aria-hidden>{icon}</i><b>{t}</b><p>{d}</p></div>
        ))}
      </section>
    </Shell>
  );
}
