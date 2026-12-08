// Pulse: a 0–100 buzz score. Every part is from data we actually collect, and the parts
// are stored with each snapshot so the UI can show why a film scores what it does.

export type PulseInput = {
  views: number | null;
  viewsPerDay: number | null; // recent daily growth in trailer views
  likes: number | null;
  comments: number | null;
  sentiment: { positive: number; negative: number } | null; // percentages of sampled comments
  trendsIndex: number | null; // Google Trends 0–100, India, last 7 days
  wikiViews7d?: number | null; // human Wikipedia pageviews across Indian-language editions + English
};

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const logScore = (v: number, ceiling: number) => clamp((Math.log10(v + 1) / Math.log10(ceiling)) * 100);

export const PULSE_WEIGHTS = { velocity: 0.25, reach: 0.2, engagement: 0.15, sentiment: 0.15, search: 0.15, wiki: 0.1 } as const;

export function pulseScore(i: PulseInput): { pulse: number; parts: Record<string, number> } {
  const parts: Record<string, number> = {};
  if (i.viewsPerDay != null) parts.velocity = logScore(i.viewsPerDay, 10_000_000); // 10M/day ≈ 100
  if (i.views != null) parts.reach = logScore(i.views, 100_000_000); // 100M views ≈ 100
  if (i.views && i.likes != null && i.comments != null)
    parts.engagement = clamp(((i.likes + 2 * i.comments) / i.views / 0.06) * 100); // 6% ≈ 100
  // Share of opinionated comments that are positive; neutral chatter doesn't move it.
  if (i.sentiment) {
    const opinionated = i.sentiment.positive + i.sentiment.negative;
    parts.sentiment = opinionated > 0 ? clamp((i.sentiment.positive / opinionated) * 100) : 50;
  }
  if (i.trendsIndex != null) parts.search = clamp(i.trendsIndex);
  // 7-day Wikipedia attention: ~1.4M views in a week (200k a day, a top Indian release) ≈ 100.
  if (i.wikiViews7d != null) parts.wiki = logScore(i.wikiViews7d, 1_400_000);

  const keys = Object.keys(parts) as (keyof typeof PULSE_WEIGHTS)[];
  const wsum = keys.reduce((a, k) => a + PULSE_WEIGHTS[k], 0);
  const pulse = wsum ? keys.reduce((a, k) => a + parts[k] * PULSE_WEIGHTS[k], 0) / wsum : 0;
  for (const k of keys) parts[k] = Math.round(parts[k]);
  return { pulse: Math.round(pulse), parts };
}

/** Daily view growth from the two most recent observations, or average since publish. */
export function viewsPerDay(
  today: { views: number; day: string },
  previous: { views: number; day: string } | null,
  publishedAt: Date | null,
  now = new Date()
): number | null {
  if (previous && previous.views != null) {
    const days = (Date.parse(today.day) - Date.parse(previous.day)) / 86_400_000;
    if (days >= 1) return Math.max(0, (today.views - previous.views) / days);
  }
  if (publishedAt) {
    const days = Math.max(1, (now.getTime() - publishedAt.getTime()) / 86_400_000);
    return today.views / days;
  }
  return null;
}
