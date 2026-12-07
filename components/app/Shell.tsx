import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";

export default async function Shell({ children, active }: { children: React.ReactNode; active?: string }) {
  const user = await getCurrentUser();
  const links = user
    ? [["dashboard", "/dashboard", "My slate"], ["releases", "/releases", "All releases"], ["planner", "/planner", "Release planner"], ["partners", "/partners", "Partners"], ...(user.role === "admin" ? [["admin", "/admin", "Admin"]] : [])]
    : [];
  return (
    <div className="mp-root theme-studio-archive app">
      <div className="mp-sheet">
        <header className="mp-top">
          <Link href={user ? "/dashboard" : "/"} className="mp-brand" style={{ textDecoration: "none" }}>
            <span className="mp-wordmark">MoviePulse</span>
            <span className="mp-brandline">Profit &amp; marketing intelligence · Indian films</span>
          </Link>
          <nav className="mp-nav" aria-label="Main">
            {links.map(([key, href, label]) => (
              <Link key={key} href={href} aria-current={active === key ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <div className="app-user">
            {user ? (
              <form action={signOut}>
                <span className="app-user-name">{user.name}</span>
                <button className="mp-bracket app-linkbtn" type="submit">Sign out</button>
              </form>
            ) : (
              <Link className="mp-bracket" href="/login">Sign in</Link>
            )}
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="mp-foot">
          <span>MoviePulse · data from TMDB, YouTube, Google Trends and your own reports</span>
          <span>Forecasts and financial scenarios are estimates, not guarantees</span>
        </footer>
      </div>
    </div>
  );
}
