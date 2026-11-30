// Opening-weekend forecast (all-India gross, ₹ crore, Fri–Sun).
//
// Model v1 is a transparent heuristic, not a trained model: trailer reach and Pulse
// set the size, a language-market factor sets the ceiling, and a calibration factor
// learned from box-office numbers admins enter rescales everything. The range widens
// when there is little calibration data, so it never claims more certainty than it has.

export const MODEL_VERSION = "v1";

// Rough relative size of each language's theatrical market (Hindi = 1).
export const MARKET: Record<string, number> = {
  hi: 1.0, te: 0.95, ta: 0.85, kn: 0.45, ml: 0.4, mr: 0.2, bn: 0.15, pa: 0.15, gu: 0.1, en: 0.35,
};

export type ForecastInput = { views: number | null; pulse: number; language: string };

export function forecastOpening(i: ForecastInput, calibration: Calibration) {
  if (!i.views) return null;
  const viewsM = i.views / 1_000_000;
  const market = MARKET[i.language] ?? 0.2;
  const mid = 3.3 * Math.pow(viewsM, 0.6) * market * (0.6 + (i.pulse / 100) * 0.8) * calibration.factor;
  const spread = calibration.films >= 5 ? 0.15 : calibration.films >= 1 ? 0.22 : 0.3;
  return { low: round1(mid * (1 - spread)), high: round1(mid * (1 + spread)), mid: round1(mid) };
}

export type Calibration = { factor: number; films: number };

/** Median of actual ÷ forecast across released films, clamped so one outlier can't wreck it. */
export function calibrate(pairs: { actual: number; forecastMid: number }[]): Calibration {
  const ratios = pairs.filter((p) => p.actual > 0 && p.forecastMid > 0).map((p) => p.actual / p.forecastMid).sort((a, b) => a - b);
  if (ratios.length === 0) return { factor: 1, films: 0 };
  const m = ratios.length % 2 ? ratios[(ratios.length - 1) / 2] : (ratios[ratios.length / 2 - 1] + ratios[ratios.length / 2]) / 2;
  return { factor: Math.max(0.3, Math.min(3, m)), films: ratios.length };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Release day through the first Sunday, at most 4 days (a Thursday release counts Thu–Sun). */
export function openingWeekendDays(releaseDate: string): string[] {
  const start = new Date(releaseDate + "T00:00:00Z");
  const days: string[] = [];
  for (let i = 0; i < 4; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    days.push(d.toISOString().slice(0, 10));
    if (d.getUTCDay() === 0) break; // Sunday
  }
  return days;
}
