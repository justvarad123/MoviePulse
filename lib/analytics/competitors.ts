// AI Competitor Strategy Intelligence: who competes with a film, how they compare, and
// which promotional moves appeared to lift their Pulse.

import { audienceOverlap, type ReleaseFilm } from "./release";
import { daysBetween } from "@/lib/time";
import { normalizeCity } from "./markets";

/** Films most likely to compete for the same audience in the same window. */
export function suggestCompetitors(film: ReleaseFilm, others: ReleaseFilm[], n = 5) {
  return others
    .filter((o) => o.id !== film.id)
    .map((o) => {
      const days = film.releaseDate && o.releaseDate ? Math.abs(daysBetween(film.releaseDate, o.releaseDate)) : 60;
      const time = days <= 7 ? 1 : days <= 21 ? 0.6 : days <= 45 ? 0.3 : 0.1;
      return { film: o, score: audienceOverlap(film, o) * time, days };
    })
    .filter((x) => x.score >= 0.1)
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

/** Share of buzzing cities two films have in common (0–100). */
export function cityOverlap(a: { city: string }[], b: { city: string }[]) {
  const A = new Set(a.map((x) => normalizeCity(x.city)));
  const B = new Set(b.map((x) => normalizeCity(x.city)));
  if (!A.size || !B.size) return null;
  const inter = [...A].filter((x) => B.has(x)).length;
  return Math.round((inter / new Set([...A, ...B]).size) * 100);
}

export type Activity = { id: number; filmId: number; day: string; channel: string; description: string };

/** Pulse change around each logged activity (day before → 3 days after). */
export function activityImpact(activities: Activity[], history: Map<number, { day: string; pulse: number }[]>) {
  return activities.map((a) => {
    const h = history.get(a.filmId) ?? [];
    const before = [...h].reverse().find((s) => s.day < a.day);
    const after = [...h].filter((s) => s.day > a.day && daysBetween(a.day, s.day) <= 3).at(-1);
    return { ...a, lift: before && after ? after.pulse - before.pulse : null };
  });
}

/** Average Pulse lift by channel across all logged competitor activity: what seems to work. */
export function patterns(impacts: { channel: string; lift: number | null }[]) {
  const by = new Map<string, number[]>();
  for (const i of impacts) if (i.lift != null) by.set(i.channel, [...(by.get(i.channel) ?? []), i.lift]);
  return [...by.entries()]
    .map(([channel, lifts]) => ({ channel, n: lifts.length, avgLift: Math.round((lifts.reduce((a, b) => a + b, 0) / lifts.length) * 10) / 10 }))
    .sort((a, b) => b.avgLift - a.avgLift);
}
