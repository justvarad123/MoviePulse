"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FILM_GROUPS, filmHref, activeFilmNav } from "@/lib/filmNav";

const ICONS: Record<string, React.ReactNode> = {
  dashboard: <path d="M4 5h7v6H4zM13 5h7v3h-7zM13 10h7v9h-7zM4 13h7v6H4z" />,
  releases: <path d="M4 6h16v12H4zM4 10h16M8 6V4M16 6V4" />,
  planner: <path d="M5 5h14v14H5zM5 9h14M9 13h2M13 13h2M9 16h2" />,
  partners: <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 3-5 6-5s6 2 6 5M16 11a2.5 2.5 0 1 0 0-5M17 14c2 .5 4 2 4 5" />,
  learning: <path d="M12 4l9 4-9 4-9-4 9-4zM7 10v5c0 1.5 2.5 3 5 3s5-1.5 5-3v-5M21 8v6" />,
  admin: <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />,
  overview: <path d="M4 12l8-7 8 7M6 10v9h12v-9" />,
  money: <path d="M12 3v18M16 7c0-1.5-1.8-2.5-4-2.5S8 5.5 8 7.5s2 2.6 4 3 4 1.2 4 3.3-1.8 3-4 3-4-1-4-2.5" />,
  marketing: <path d="M4 14V10l12-5v14L4 14zM16 9h2a2 2 0 0 1 0 4h-2M7 15l1 5h3l-1-4.5" />,
  release: <path d="M5 4h14v16H5zM9 4v16M15 4v16M5 9h4M15 9h4M5 15h4M15 15h4" />,
};
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[name]}</svg>
);

export default function SideNav({ links, film }: { links: [string, string, string][]; film?: { id: number; title: string } }) {
  const path = usePathname();
  const active = film ? activeFilmNav(path, film.id) : null;
  return (
    <>
      <nav className="fr-nav" aria-label="Main">
        {links.map(([key, href, label]) => (
          <Link key={key} href={href} aria-current={!film && (path === href || path.startsWith(href + "/")) ? "page" : undefined}
            className={film && key === "releases" ? "is-open" : undefined}>
            <Icon name={key} />{label}
          </Link>
        ))}
      </nav>
      {film && active && (
        <nav className="fr-nav fr-film" aria-label="This film">
          <p className="fr-nav-label">This film</p>
          <p className="fr-filmtitle" title={film.title}>{film.title}</p>
          {FILM_GROUPS.map((g) => {
            const open = active.group.key === g.key;
            return (
              <div key={g.key}>
                <Link href={filmHref(film.id, g.items[0].slug)} aria-current={open && g.items.length === 1 ? "page" : undefined} className={open && g.items.length > 1 ? "is-open" : undefined}>
                  <Icon name={g.key} />{g.label}
                </Link>
                {open && g.items.length > 1 && (
                  <div className="fr-sub">
                    {g.items.map((i) => (
                      <Link key={i.slug} href={filmHref(film.id, i.slug)} aria-current={active.item.slug === i.slug ? "page" : undefined}>{i.label}</Link>
                    ))}
                    {g.key === "release" && <Link href={`/planner?film=${film.id}`}>Release date planner</Link>}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      )}
    </>
  );
}
