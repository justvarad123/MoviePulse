// Release Strategy Advisor: compares candidate release dates on competition, holidays and season.
//
// Competition comes from the films MoviePulse tracks (their dates, languages, genres and Pulse).
// Holidays are a reference list; lunar festival dates are provisional and can shift by a day.

import { addDays, daysBetween } from "@/lib/time";

export type Holiday = { day: string; name: string; regions: string[] | "all"; weight: number; provisional?: boolean };

// regions = film languages whose audience celebrates it most; "all" = pan-India.
export const HOLIDAYS: Holiday[] = [
  { day: "2026-01-14", name: "Makar Sankranti / Pongal", regions: ["ta", "te", "kn", "mr", "gu"], weight: 1 },
  { day: "2026-01-26", name: "Republic Day", regions: "all", weight: 0.6 },
  { day: "2026-03-04", name: "Holi", regions: ["hi", "pa", "gu"], weight: 0.6 },
  { day: "2026-03-19", name: "Ugadi / Gudi Padwa", regions: ["te", "kn", "mr"], weight: 0.8 },
  { day: "2026-03-21", name: "Eid al-Fitr", regions: "all", weight: 0.9, provisional: true },
  { day: "2026-04-14", name: "Baisakhi / Tamil New Year / Vishu / Poila Baisakh", regions: ["pa", "ta", "ml", "bn"], weight: 0.8 },
  { day: "2026-05-27", name: "Eid al-Adha", regions: "all", weight: 0.6, provisional: true },
  { day: "2026-08-15", name: "Independence Day", regions: "all", weight: 0.8 },
  { day: "2026-08-26", name: "Onam", regions: ["ml"], weight: 1 },
  { day: "2026-08-28", name: "Raksha Bandhan", regions: ["hi", "pa", "gu"], weight: 0.5 },
  { day: "2026-09-14", name: "Ganesh Chaturthi", regions: ["mr", "te", "kn", "hi"], weight: 0.7 },
  { day: "2026-10-20", name: "Dussehra / Durga Puja", regions: "all", weight: 0.9 },
  { day: "2026-11-08", name: "Diwali", regions: "all", weight: 1 },
  { day: "2026-12-25", name: "Christmas", regions: "all", weight: 0.7 },
  { day: "2027-01-14", name: "Makar Sankranti / Pongal", regions: ["ta", "te", "kn", "mr", "gu"], weight: 1 },
  { day: "2027-01-26", name: "Republic Day", regions: "all", weight: 0.6 },
  { day: "2027-03-10", name: "Eid al-Fitr", regions: "all", weight: 0.9, provisional: true },
  { day: "2027-03-22", name: "Holi", regions: ["hi", "pa", "gu"], weight: 0.6, provisional: true },
  { day: "2027-04-07", name: "Ugadi / Gudi Padwa", regions: ["te", "kn", "mr"], weight: 0.8, provisional: true },
  { day: "2027-04-14", name: "Baisakhi / Tamil New Year / Vishu / Poila Baisakh", regions: ["pa", "ta", "ml", "bn"], weight: 0.8 },
  { day: "2027-05-17", name: "Eid al-Adha", regions: "all", weight: 0.6, provisional: true },
  { day: "2027-08-15", name: "Independence Day", regions: "all", weight: 0.8 },
  { day: "2027-08-17", name: "Raksha Bandhan", regions: ["hi", "pa", "gu"], weight: 0.5 },
  { day: "2027-09-04", name: "Ganesh Chaturthi", regions: ["mr", "te", "kn", "hi"], weight: 0.7 },
  { day: "2027-09-12", name: "Onam", regions: ["ml"], weight: 1 },
  { day: "2027-10-09", name: "Dussehra / Durga Puja", regions: "all", weight: 0.9 },
  { day: "2027-10-29", name: "Diwali", regions: "all", weight: 1 },
  { day: "2027-12-25", name: "Christmas", regions: "all", weight: 0.7 },
];

export type ReleaseFilm = { id: number; title: string; language: string; genres: string[]; releaseDate: string | null; pulse: number | null; views: number | null };

export type DateAssessment = {
  date: string; weekday: string; score: number;
  holidays: { name: string; weight: number; provisional?: boolean }[];
  clashes: { film: ReleaseFilm; overlap: number; strength: number; daysApart: number }[];
  pressure: number; filmsSameWeek: number; season: string | null; reasons: string[];
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** How much two films fight for the same audience (0–1.3): language first, then genre. */
export function audienceOverlap(a: { language: string; genres: string[] }, b: { language: string; genres: string[] }) {
  const lang = a.language === b.language ? 1 : a.language === "hi" || b.language === "hi" ? 0.35 : 0.15;
  const genre = a.genres.some((g) => b.genres.includes(g)) ? 0.3 : 0;
  return lang + genre;
}

/** A competitor's pull: Pulse if we have it, else trailer reach, else a middling default. */
export const strength = (f: ReleaseFilm) =>
  f.pulse != null ? f.pulse / 100 : f.views != null ? Math.min(1, Math.log10(f.views + 1) / 8) : 0.4;

export function assessDate(film: { id?: number; language: string; genres: string[] }, date: string, others: ReleaseFilm[]): DateAssessment {
  const reasons: string[] = [];
  const dow = new Date(date + "T00:00:00Z").getUTCDay();

  // Holidays inside the opening window (release day to +3) or a day before (long weekend run-up).
  const holidays = HOLIDAYS.filter((h) => { const d = daysBetween(date, h.day); return d >= -1 && d <= 3; })
    .map((h) => ({ name: h.name, provisional: h.provisional, weight: h.regions === "all" ? h.weight : h.regions.includes(film.language) ? h.weight : h.weight * 0.25 }));
  const holidayBoost = Math.min(1.2, holidays.reduce((a, h) => a + h.weight, 0));
  for (const h of holidays) if (h.weight >= 0.5) reasons.push(`${h.name} falls in the opening window${h.provisional ? " (date provisional)" : ""}.`);

  const clashes = others
    .filter((o) => o.id !== film.id && o.releaseDate && Math.abs(daysBetween(date, o.releaseDate)) <= 10)
    .map((o) => ({ film: o, overlap: audienceOverlap(film, o), strength: strength(o), daysApart: daysBetween(date, o.releaseDate!) }))
    .sort((a, b) => b.overlap * b.strength - a.overlap * a.strength);
  const pressure = clashes.reduce((a, c) => {
    const prox = Math.abs(c.daysApart) <= 3 ? 1 : Math.abs(c.daysApart) <= 7 ? 0.5 : 0.2;
    // A film that opened a week earlier is in its second week: less of a threat.
    const age = c.daysApart < -3 ? 0.6 : 1;
    return a + c.overlap * c.strength * prox * age;
  }, 0);
  const filmsSameWeek = clashes.filter((c) => Math.abs(c.daysApart) <= 3).length;
  for (const c of clashes.slice(0, 2)) if (c.overlap * c.strength >= 0.35)
    reasons.push(`${c.film.title} ${c.daysApart === 0 ? "releases the same day" : c.daysApart > 0 ? `releases ${c.daysApart} days later` : `released ${-c.daysApart} days earlier`} and shares your audience${c.film.pulse != null ? ` (Pulse ${c.film.pulse})` : ""}.`);
  if (filmsSameWeek >= 3) reasons.push(`${filmsSameWeek} other releases that week: screens will be split.`);

  const md = date.slice(5);
  const seasons: string[] = [];
  let penalty = 0;
  if (md >= "03-01" && md <= "03-31") { seasons.push("Board exams"); penalty += 6; }
  if (md >= "03-22" && md <= "05-31") { seasons.push("IPL season"); penalty += 5; }
  const season = seasons.length ? seasons.join(" + ") : null;
  if (season) reasons.push(`${season}: some audiences will be busy.`);
  if (dow !== 5 && dow !== 4) { penalty += 4; reasons.push(`${WEEKDAYS[dow]} release: Indian films usually open on Friday (or Thursday before a holiday).`); }

  const score = Math.round(Math.max(0, Math.min(100, 55 + holidayBoost * 22 - pressure * 28 - Math.max(0, filmsSameWeek - 2) * 4 - penalty)));
  if (!reasons.length) reasons.push("No major clash or holiday: a clean, ordinary weekend.");
  return { date, weekday: WEEKDAYS[dow], score, holidays, clashes, pressure: Math.round(pressure * 100) / 100, filmsSameWeek, season, reasons };
}

/** Fridays in a window, best first — used to suggest dates the producer hasn't thought of. */
export function suggestFridays(film: { id?: number; language: string; genres: string[] }, from: string, weeks: number, others: ReleaseFilm[]) {
  const start = new Date(from + "T00:00:00Z");
  const toFri = (5 - start.getUTCDay() + 7) % 7;
  const out: DateAssessment[] = [];
  for (let i = 0; i < weeks; i++) out.push(assessDate(film, addDays(from, toFri + i * 7), others));
  return out.sort((a, b) => b.score - a.score);
}

/** T-minus promotional calendar, with city focus taken from the market segments. */
export function promoTimeline(releaseDate: string, growCities: string[], hotCities: string[]) {
  const g = growCities.slice(0, 3).join(", ") || "your growth cities";
  const h = hotCities.slice(0, 3).join(", ") || "your strongest cities";
  const steps: [number, string, string][] = [
    [-45, "Teaser / first look", "Launch everywhere; measure which cities respond."],
    [-30, "Trailer", "Push trailer with tracked links; start the funnel."],
    [-25, "First song", `Regional radio and reels in ${g}.`],
    [-21, "Creator wave 1", `Regional-language influencers in ${g} react to the top trailer moments.`],
    [-14, "College & press", `College events and regional press in ${g}.`],
    [-10, "Short-form cuts", "Cut 3–4 shorts around the strongest trailer moments; A/B test thumbnails."],
    [-7, "Advance booking opens", `Retarget link clickers; booking reminders in ${h}.`],
    [-3, "Cast city tour", `Appearances in ${h} to convert hype into first-day sales.`],
    [0, "Release", "Watch occupancy by city; add shows where they sell out."],
    [3, "Word of mouth", "Amplify audience reactions; move spend to cities with strong occupancy."],
    [7, "Week 2 push", "Reallocate budget to the best cost-per-booking channels and cities."],
  ];
  return steps.map(([d, title, detail]) => ({ day: addDays(releaseDate, d), offset: d, title, detail }));
}
