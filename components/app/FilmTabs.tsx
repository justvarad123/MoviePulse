"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["", "Overview"], ["money", "Money"], ["markets", "Markets & budget"], ["theatres", "Theatres"], ["campaigns", "Campaigns"],
  ["funnel", "Conversion"], ["trailer", "Trailer"], ["competitors", "Competitors"], ["partners", "Partners"], ["autopilot", "Autopilot"],
] as const;

export default function FilmTabs({ id }: { id: number }) {
  const path = usePathname();
  const base = `/films/${id}`;
  return (
    <nav className="app-tabs" aria-label="Film workspace">
      {TABS.map(([slug, label]) => {
        const href = slug ? `${base}/${slug}` : base;
        const on = slug ? path.startsWith(href) : path === base;
        return <Link key={slug} href={href} aria-current={on ? "page" : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
