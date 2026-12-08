import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import SideNav from "@/components/app/SideNav";

export default async function Shell({ children, film }: { children: React.ReactNode; active?: string; film?: { id: number; title: string } }) {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div className="mp-root theme-fresh app">
        <a className="fr-skip" href="#main">Skip to content</a>
        <header className="fr-top">
          <Link href="/" className="fr-brand"><span className="fr-logo">P</span><b>MoviePulse</b></Link>
          <nav>
            <Link className="app-btn app-btn-ghost" href="/login">Sign in</Link>
            <Link className="app-btn" href="/signup">Get started</Link>
          </nav>
        </header>
        <main id="main" className="fr-public">{children}</main>
      </div>
    );
  }

  const links: [string, string, string][] = [
    ["dashboard", "/dashboard", "My slate"], ["releases", "/releases", "All releases"], ["planner", "/planner", "Release planner"], ["partners", "/partners", "Creators & brands"], ["learning", "/learning", "Learning"],
    ...(user.role === "admin" ? [["admin", "/admin", "Admin"] as [string, string, string]] : []),
  ];
  return (
    <div className="mp-root theme-fresh app">
      <a className="fr-skip" href="#main">Skip to content</a>
      <div className="fr-shell">
        <aside className="fr-side">
          <Link href="/dashboard" className="fr-brand">
            <span className="fr-logo">P</span>
            <span><b>MoviePulse</b><small>Profit &amp; marketing for films</small></span>
          </Link>
          <SideNav links={links} film={film} />
          <form action={signOut} className="fr-user">
            <span className="fr-avatar" aria-hidden>{user.name.slice(0, 1).toUpperCase()}</span>
            <div><b>{user.name}</b><button type="submit">Sign out</button></div>
          </form>
        </aside>
        <div className="fr-main">
          <main id="main">{children}</main>
          <footer className="fr-foot">
            <span>Data from TMDB, YouTube, Wikipedia, Google Trends, your connected Instagram and your own reports. This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
            <span>Forecasts and financial scenarios are estimates, not guarantees</span>
          </footer>
        </div>
      </div>
    </div>
  );
}
