// Audience Conversion Intelligence: from trailer view to ticket, wherever data exists.
//
// Stages we can count: trailer views and engagement (YouTube), tracked clicks on booking links
// (MoviePulse short links), and anything the team enters from YouTube Studio or ticketing
// reports (watch-through, booking page visits, tickets sold). Search interest is an index,
// not a count, so it is shown beside the funnel rather than in it.

export type FunnelInput = {
  views: number | null;
  engaged: number | null; // likes + comments
  avgViewPct: number | null; // % still watching at the 75% mark, from YouTube Studio, entered
  clicks: number; // tracked booking-link clicks
  pageVisits: number | null; // booking page visits, entered
  tickets: number | null; // tickets sold, entered
};

export type Stage = { key: string; label: string; value: number | null; source: string; rateFromPrev: number | null };

export function funnel(i: FunnelInput): Stage[] {
  // avgViewPct = share of viewers still watching at the 75% mark (YouTube Studio audience retention).
  const watched = i.views != null && i.avgViewPct != null ? Math.round(i.views * Math.min(1, i.avgViewPct / 100)) : null;
  const raw: Omit<Stage, "rateFromPrev">[] = [
    { key: "views", label: "Watched the trailer", value: i.views, source: "YouTube" },
    { key: "watched", label: "Watched most of it", value: watched, source: "YouTube Studio watch-through, entered" },
    { key: "engaged", label: "Liked or commented", value: i.engaged, source: "YouTube" },
    { key: "clicks", label: "Clicked a booking link", value: i.clicks, source: "MoviePulse tracked links" },
    { key: "visits", label: "Reached the booking page", value: i.pageVisits, source: "Ticketing report, entered" },
    { key: "tickets", label: "Bought tickets", value: i.tickets, source: "Ticketing report, entered" },
  ];
  let prev: number | null = null;
  return raw.map((s) => {
    const rate = prev != null && s.value != null && prev > 0 ? s.value / prev : null;
    if (s.value != null) prev = s.value;
    return { ...s, rateFromPrev: rate };
  });
}

/** The step that loses the most people relative to a healthy benchmark, with what to do about it. */
export function biggestLeak(stages: Stage[]) {
  const bench: Record<string, { rate: number; fix: string }> = {
    watched: { rate: 0.45, fix: "Viewers drop before the hook. Cut a shorter teaser that opens on the strongest moment." },
    engaged: { rate: 0.02, fix: "People watch but don't react. Seed creator reactions and pin a question in the comments." },
    clicks: { rate: 0.004, fix: "Interest isn't turning into intent. Put booking links in every post, description and story." },
    visits: { rate: 0.6, fix: "Clicks aren't reaching the booking page. Check the link lands on the right city and date." },
    tickets: { rate: 0.12, fix: "Visitors leave without booking. Check show availability, timings and prices in those cities." },
  };
  let worst: { stage: Stage; ratio: number; fix: string } | null = null;
  for (const s of stages) {
    const b = bench[s.key];
    if (!b || s.rateFromPrev == null) continue;
    const ratio = s.rateFromPrev / b.rate;
    if (ratio < 1 && (!worst || ratio < worst.ratio)) worst = { stage: s, ratio, fix: b.fix };
  }
  return worst;
}

/** Cities where people click but don't buy (retarget) or buzz but don't click (awareness → intent). */
export function retargeting(rows: { city: string; clicks: number; tickets: number | null; buzz: number | null }[]) {
  const out: { city: string; action: string; why: string }[] = [];
  const totalClicks = rows.reduce((a, r) => a + r.clicks, 0);
  for (const r of rows) {
    const conv = r.tickets != null && r.clicks > 0 ? r.tickets / r.clicks : null;
    if (r.clicks >= Math.max(20, totalClicks * 0.08) && (conv == null || conv < 0.1))
      out.push({ city: r.city, action: "Retarget link clickers", why: `${r.clicks} clicks${conv != null ? ` but only ${Math.round(conv * 100)}% bought` : " and no tickets recorded yet"}. Show them a booking-open reminder with show times.` });
    else if ((r.buzz ?? 0) >= 50 && r.clicks < Math.max(5, totalClicks * 0.03))
      out.push({ city: r.city, action: "Turn searches into clicks", why: `Search interest is ${r.buzz} but few people click through. Run search and story ads with a booking link.` });
  }
  return out;
}

/** Two-proportion z-test: is variant B's click-through rate really different from A's? */
export function abTest(a: { clicks: number; impressions: number }, b: { clicks: number; impressions: number }) {
  if (a.impressions <= 0 || b.impressions <= 0) return null;
  const p1 = a.clicks / a.impressions, p2 = b.clicks / b.impressions;
  const p = (a.clicks + b.clicks) / (a.impressions + b.impressions);
  const se = Math.sqrt(p * (1 - p) * (1 / a.impressions + 1 / b.impressions));
  if (se === 0) return { lift: 0, z: 0, pValue: 1, significant: false };
  const z = (p2 - p1) / se;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  return { lift: p1 > 0 ? (p2 - p1) / p1 : null, z, pValue, significant: pValue < 0.05 };
}

function normalCdf(x: number) {
  // Abramowitz–Stegun approximation, accurate to ~1e-7.
  const t = 1 / (1 + 0.2316419 * x);
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return 1 - q;
}
