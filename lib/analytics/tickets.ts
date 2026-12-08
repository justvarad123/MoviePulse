// Ticket-sales reports: parse what distributors and ticketing partners actually send (CSV, TSV or
// Excel, with their own column names and Indian date formats), then turn the rows into
// before-release (advance booking) and after-release (occupancy, drop-off) signals.
//
// A row is a snapshot: "as of <report day>, <tickets> were sold for shows on <show day> in
// <city>/<cinema>". Rows reported before the show day are advance bookings; rows reported on
// or after it are actuals.

import { normalizeCity } from "./markets";

export type Cell = string | number | boolean | Date | null | undefined;

export type TicketRow = {
  showDate: string; // YYYY-MM-DD
  city: string;
  cinema: string; // "" when the report is city-level
  screens: number | null;
  shows: number | null;
  seats: number | null; // capacity across those shows
  tickets: number | null;
  grossInr: number | null; // rupees
  occupancyPct: number | null;
};

export type ParseResult = { rows: TicketRow[]; skipped: { line: number; reason: string }[]; columns: Partial<Record<Field, string>> };

type Field = "showDate" | "city" | "cinema" | "screens" | "shows" | "seats" | "tickets" | "gross" | "occupancy";

// Header names seen in BookMyShow / District / exhibitor reports, lower-cased with punctuation removed.
// Order matters: the first field whose alias matches wins, so "seats sold" maps to tickets, not seats.
const ALIASES: [Field, string[]][] = [
  ["tickets", ["tickets sold", "tickets", "ticket count", "admits", "admissions", "seats sold", "sold seats", "sold", "footfall", "footfalls", "qty", "quantity", "no of tickets", "booked", "booked seats"]],
  ["occupancy", ["occupancy", "occupancy %", "occupancy pct", "occ", "occ %", "occupancy percent", "fill rate"]],
  ["showDate", ["show date", "showdate", "date", "day", "show day", "screening date", "date of show", "business date"]],
  ["city", ["city", "city name", "town", "location", "market", "centre", "center"]],
  ["cinema", ["cinema", "cinema name", "theatre", "theater", "theatre name", "theater name", "venue", "property", "multiplex", "screen name"]],
  ["screens", ["screens", "screen count", "no of screens", "screens count"]],
  ["shows", ["shows", "show count", "no of shows", "shows count", "number of shows", "total shows"]],
  ["seats", ["capacity", "seats", "total seats", "seat capacity", "seats available", "available seats", "total capacity"]],
  ["gross", ["gross", "gross collection", "collection", "collections", "revenue", "amount", "gbo", "gross amount", "sales", "box office"]],
];

const clean = (s: string) => s.toLowerCase().replace(/[₹()\[\]]/g, " ").replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ").trim();

/** Map header cells to fields. Unknown columns are ignored. */
export function mapHeaders(header: Cell[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  const names = header.map((h) => clean(String(h ?? "")));
  for (const [field, aliases] of ALIASES) {
    // Exact match, or a longer header that starts with a multi-letter alias ("gross collection excl gst").
    const idx = names.findIndex((n, i) => n && !Object.values(out).includes(i) && aliases.some((a) => n === a || n.replace(/ %$/, "") === a || (a.length >= 5 && n.startsWith(`${a} `))));
    if (idx >= 0) out[field] = idx;
  }
  return out;
}

/** Split CSV/TSV text into rows (handles quotes, commas inside quotes, CRLF). */
export function splitDelimited(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** Dates as Indian reports write them. Ambiguous numeric dates are read day-first (12/01 = 12 Jan). */
export function parseDate(v: Cell): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return valid(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === "number" && v > 30000 && v < 80000) { // Excel serial date
    const dt = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000);
    return valid(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const s = String(v ?? "").trim().replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*,?\s+/i, ""); // drop a leading weekday ("Fri, 18 Dec")
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return valid(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) return valid(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[-\s/]*([a-z]{3,9})[-\s/,]*(\d{2,4})$/i))) { const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()]; return mo ? valid(+m[3] < 100 ? 2000 + +m[3] : +m[3], mo, +m[1]) : null; }
  if ((m = s.match(/^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/i))) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; return mo ? valid(+m[3], mo, +m[2]) : null; }
  return null;
}

export type GrossUnit = "rupees" | "lakh" | "crore";
const UNIT: Record<GrossUnit, number> = { rupees: 1, lakh: 1e5, crore: 1e7 };

/** Numbers with Indian grouping (1,23,456), ₹, %, "12.5 L", "1.2 Cr". */
export function parseNumber(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim().toLowerCase();
  if (!s || s === "-" || s === "na" || s === "n/a") return null;
  let mult = 1;
  if (/\s*(cr|crore|crores)$/.test(s)) { mult = 1e7; s = s.replace(/\s*(cr|crore|crores)$/, ""); }
  else if (/\s*(l|lac|lacs|lakh|lakhs)$/.test(s)) { mult = 1e5; s = s.replace(/\s*(l|lac|lacs|lakh|lakhs)$/, ""); }
  else if (/\s*k$/.test(s)) { mult = 1e3; s = s.replace(/\s*k$/, ""); }
  s = s.replace(/[₹,%\s]|rs\.?|inr/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s) * mult;
}

const MAX_ROWS = 20_000;

/** Parse a report table (first non-empty row with a date and city column is the header). */
export function parseReport(table: Cell[][], unit: GrossUnit = "rupees"): ParseResult {
  const skipped: ParseResult["skipped"] = [];
  // Some exports have a title block above the table: find the header row in the first 15 rows.
  let headerAt = -1, cols: Partial<Record<Field, number>> = {};
  for (let i = 0; i < Math.min(15, table.length); i++) {
    const c = mapHeaders(table[i]);
    if (c.showDate != null && c.city != null && (c.tickets != null || c.occupancy != null)) { headerAt = i; cols = c; break; }
  }
  if (headerAt < 0) {
    return { rows: [], skipped: [{ line: 1, reason: "Couldn't find the header row. It needs a date column, a city column, and tickets sold or occupancy." }], columns: {} };
  }
  const header = table[headerAt];
  const columns = Object.fromEntries(Object.entries(cols).map(([f, i]) => [f, String(header[i as number] ?? "")])) as ParseResult["columns"];

  const rows: TicketRow[] = [];
  for (let i = headerAt + 1; i < table.length; i++) {
    const r = table[i];
    const line = i + 1;
    if (rows.length >= MAX_ROWS) { skipped.push({ line, reason: `Only the first ${MAX_ROWS.toLocaleString("en-IN")} rows are imported` }); break; }
    const get = (f: Field) => (cols[f] != null ? r[cols[f]!] : undefined);
    const cityRaw = String(get("city") ?? "").trim();
    if (/^(total|grand total|sub ?total|all india)$/i.test(cityRaw) || /^(total|grand total)/i.test(String(r[0] ?? "").trim())) continue; // summary rows
    const showDate = parseDate(get("showDate"));
    if (!showDate) { if (r.some((c) => String(c ?? "").trim())) skipped.push({ line, reason: "Unreadable show date" }); continue; }
    if (!cityRaw) { skipped.push({ line, reason: "Missing city" }); continue; }
    const tickets = parseNumber(get("tickets"));
    const seats = parseNumber(get("seats"));
    let occ = parseNumber(get("occupancy"));
    if (occ != null && occ > 0 && occ <= 1 && String(get("occupancy") ?? "").indexOf("%") < 0 && typeof get("occupancy") === "number") occ *= 100; // 0.42 → 42%
    if (occ == null && tickets != null && seats) occ = (tickets / seats) * 100;
    if (tickets == null && occ == null) { skipped.push({ line, reason: "No tickets sold or occupancy" }); continue; }
    if ((tickets ?? 0) < 0 || (occ ?? 0) < 0 || (occ ?? 0) > 100.5 || (seats != null && tickets != null && tickets > seats * 1.02)) { skipped.push({ line, reason: "Numbers out of range" }); continue; }
    const gross = parseNumber(get("gross"));
    rows.push({
      showDate,
      city: normalizeCity(cityRaw).slice(0, 60),
      cinema: String(get("cinema") ?? "").trim().replace(/\s+/g, " ").slice(0, 120),
      screens: parseNumber(get("screens")),
      shows: parseNumber(get("shows")),
      seats,
      tickets: tickets != null ? Math.round(tickets) : null,
      grossInr: gross != null ? Math.round(gross * (String(get("gross") ?? "").match(/cr|l|lakh|lac|k/i) ? 1 : UNIT[unit])) : null,
      occupancyPct: occ != null ? Math.round(Math.min(100, occ) * 10) / 10 : null,
    });
  }
  return { rows, skipped, columns };
}

// ---- Analysis -------------------------------------------------------------------------------

export type StoredRow = TicketRow & { reportDay: string };

type Agg = { tickets: number; seats: number; gross: number; shows: number; occWeighted: number; occWeight: number; cinemas: Set<string> };
const emptyAgg = (): Agg => ({ tickets: 0, seats: 0, gross: 0, shows: 0, occWeighted: 0, occWeight: 0, cinemas: new Set() });
function add(a: Agg, r: TicketRow) {
  a.tickets += r.tickets ?? 0; a.gross += r.grossInr ?? 0; a.shows += r.shows ?? 0; a.seats += r.seats ?? 0;
  if (r.occupancyPct != null) { const w = r.seats ?? r.shows ?? 1; a.occWeighted += r.occupancyPct * w; a.occWeight += w; }
  if (r.cinema) a.cinemas.add(r.cinema);
}
const occOf = (a: Agg) => (a.seats > 0 && a.tickets > 0 ? (a.tickets / a.seats) * 100 : a.occWeight > 0 ? a.occWeighted / a.occWeight : null);
const round1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

/** For each show day, the rows from the latest report that covers it (reports are snapshots). */
export function latestPerShowDay(rows: StoredRow[], { advanceOnly = false, actualOnly = false } = {}) {
  const latest = new Map<string, string>();
  for (const r of rows) {
    const isAdvance = r.reportDay < r.showDate;
    if ((advanceOnly && !isAdvance) || (actualOnly && isAdvance)) continue;
    if ((latest.get(r.showDate) ?? "") < r.reportDay) latest.set(r.showDate, r.reportDay);
  }
  return rows.filter((r) => latest.get(r.showDate) === r.reportDay && (!advanceOnly || r.reportDay < r.showDate) && (!actualOnly || r.reportDay >= r.showDate));
}

export type DayTotal = { day: string; tickets: number; gross: number; shows: number; occupancyPct: number | null; reportDay: string; changePct: number | null };

/** Totals per show day (actuals), with day-on-day change in tickets. */
export function dailyActuals(rows: StoredRow[]): DayTotal[] {
  const by = new Map<string, Agg & { reportDay: string }>();
  for (const r of latestPerShowDay(rows, { actualOnly: true })) {
    const a = by.get(r.showDate) ?? Object.assign(emptyAgg(), { reportDay: r.reportDay });
    add(a, r); by.set(r.showDate, a);
  }
  const days = [...by.entries()].sort(([a], [b]) => a.localeCompare(b));
  return days.map(([day, a], i) => {
    const prev = i > 0 ? days[i - 1][1].tickets : 0;
    return { day, tickets: a.tickets, gross: a.gross, shows: a.shows, occupancyPct: round1(occOf(a)), reportDay: a.reportDay, changePct: i > 0 && prev > 0 ? Math.round(((a.tickets - prev) / prev) * 100) : null };
  });
}

export type CityTotal = { city: string; tickets: number; gross: number; shows: number; screens: number; cinemas: number; occupancyPct: number | null };

export function byCity(rows: TicketRow[]): CityTotal[] {
  const m = new Map<string, Agg & { screens: number }>();
  for (const r of rows) { const a = m.get(r.city) ?? Object.assign(emptyAgg(), { screens: 0 }); add(a, r); a.screens += r.screens ?? 0; m.set(r.city, a); }
  return [...m.entries()].map(([city, a]) => ({ city, tickets: a.tickets, gross: a.gross, shows: a.shows, screens: a.screens || a.cinemas.size, cinemas: a.cinemas.size, occupancyPct: round1(occOf(a)) }))
    .sort((a, b) => b.tickets - a.tickets || (b.occupancyPct ?? 0) - (a.occupancyPct ?? 0));
}

/** City totals for one show day from its latest report. */
export function cityTotalsFor(rows: StoredRow[], showDate: string, opts: { advanceOnly?: boolean; actualOnly?: boolean } = {}) {
  return byCity(latestPerShowDay(rows, opts).filter((r) => r.showDate === showDate));
}

/** Advance bookings for one show day, as each report saw them: the booking pace. */
export function advancePace(rows: StoredRow[], showDate: string) {
  const m = new Map<string, Agg>();
  for (const r of rows) if (r.showDate === showDate && r.reportDay < r.showDate) { const a = m.get(r.reportDay) ?? emptyAgg(); add(a, r); m.set(r.reportDay, a); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([reportDay, a]) => ({
    reportDay, daysBefore: Math.round((Date.parse(showDate) - Date.parse(reportDay)) / 86_400_000), tickets: a.tickets, gross: a.gross, shows: a.shows, occupancyPct: round1(occOf(a)),
  }));
}

export type BookingGap = { city: string; buzz: number; bookingShare: number; buzzShare: number; signal: "push" | "strong" | "in-line" };

/**
 * Where buzz and bookings disagree. A city with a bigger share of buzz than of advance tickets
 * is where interest isn't converting yet: push ads or check show availability there.
 */
export function buzzVsBookings(cities: CityTotal[], buzz: { city: string; buzz: number | null }[]): BookingGap[] {
  const buzzMap = new Map(buzz.filter((b) => (b.buzz ?? 0) > 0).map((b) => [normalizeCity(b.city), b.buzz!]));
  const both = cities.filter((c) => buzzMap.has(c.city) && c.tickets > 0);
  const t = both.reduce((a, c) => a + c.tickets, 0), b = both.reduce((a, c) => a + buzzMap.get(c.city)!, 0);
  if (both.length < 2 || t === 0 || b === 0) return [];
  return both.map((c) => {
    const bookingShare = (c.tickets / t) * 100, buzzShare = (buzzMap.get(c.city)! / b) * 100;
    const signal: BookingGap["signal"] = buzzShare >= bookingShare * 1.4 && buzzShare - bookingShare >= 4 ? "push" : bookingShare >= buzzShare * 1.25 ? "strong" : "in-line";
    return { city: c.city, buzz: buzzMap.get(c.city)!, bookingShare: Math.round(bookingShare * 10) / 10, buzzShare: Math.round(buzzShare * 10) / 10, signal };
  }).sort((a, z) => (a.signal === "push" ? -1 : 0) - (z.signal === "push" ? -1 : 0) || (z.buzzShare - z.bookingShare) - (a.buzzShare - a.bookingShare));
}

/** Show-count advice from actual occupancy. */
export function showAdvice(occ: number | null): { signal: "add" | "hold" | "cut"; reason: string } {
  if (occ == null) return { signal: "hold", reason: "No occupancy reported" };
  if (occ >= 65) return { signal: "add", reason: "Running full: add shows or bigger screens" };
  if (occ <= 15) return { signal: "cut", reason: "Mostly empty: move shows to stronger cities" };
  return { signal: "hold", reason: "Healthy" };
}
