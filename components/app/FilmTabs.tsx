"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FILM_GROUPS, filmHref, activeFilmNav } from "@/lib/filmNav";

/** Film navigation inside the page, used on small screens where the sidebar collapses. */
export default function FilmTabs({ id }: { id: number }) {
  const path = usePathname();
  const { group, item } = activeFilmNav(path, id);
  return (
    <>
      <nav className="fr-filmnav" aria-label="Film sections">
        {FILM_GROUPS.map((g) => (
          <Link key={g.key} href={filmHref(id, g.items[0].slug)} aria-current={g.key === group.key ? "page" : undefined}>{g.label}</Link>
        ))}
      </nav>
      {group.items.length > 1 && (
        <nav className="fr-filmnav fr-filmnav-sub" aria-label={`${group.label} pages`}>
          {group.items.map((i) => (
            <Link key={i.slug} href={filmHref(id, i.slug)} aria-current={i.slug === item.slug ? "page" : undefined}>{i.label}</Link>
          ))}
        </nav>
      )}
    </>
  );
}
