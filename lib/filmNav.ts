// The film workspace, grouped into four areas instead of ten tabs.
export type NavItem = { slug: string; label: string };
export type NavGroup = { key: string; label: string; items: NavItem[] };

export const FILM_GROUPS: NavGroup[] = [
  { key: "overview", label: "Overview", items: [{ slug: "", label: "Overview" }, { slug: "cast", label: "Cast pull" }] },
  { key: "money", label: "Money", items: [{ slug: "money", label: "Profit & budget" }] },
  {
    key: "marketing", label: "Marketing", items: [
      { slug: "growth", label: "Growth engine" },
      { slug: "playbook", label: "Low-hype cities" },
      { slug: "markets", label: "Cities & budget" },
      { slug: "social", label: "Instagram" },
      { slug: "campaigns", label: "Campaigns" },
      { slug: "funnel", label: "Conversion" },
      { slug: "trailer", label: "Trailer" },
      { slug: "partners", label: "Creators & brands" },
      { slug: "autopilot", label: "Autopilot" },
    ],
  },
  {
    key: "release", label: "Release", items: [
      { slug: "tickets", label: "Ticket sales" },
      { slug: "theatres", label: "Theatres" },
      { slug: "competitors", label: "Competitors" },
      { slug: "autopsy", label: "Flop autopsy & risk" },
    ],
  },
];

export const filmHref = (id: number, slug: string) => (slug ? `/films/${id}/${slug}` : `/films/${id}`);

/** Which group and item a pathname belongs to. */
export function activeFilmNav(path: string, id: number) {
  const rest = path.replace(`/films/${id}`, "").replace(/^\//, "").split("/")[0] ?? "";
  for (const g of FILM_GROUPS) for (const i of g.items) if (i.slug === rest) return { group: g, item: i };
  return { group: FILM_GROUPS[0], item: FILM_GROUPS[0].items[0] };
}
