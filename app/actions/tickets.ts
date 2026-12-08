"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { istDay } from "@/lib/time";
import { parseReport, splitDelimited, type Cell, type TicketRow } from "@/lib/analytics/tickets";

export type ActionState = { ok?: string; error?: string; details?: string[] } | undefined;

const { ticketImports, ticketSales, theatreStats, films } = schema;
const MAX_BYTES = 5 * 1024 * 1024;

const touch = (filmId: number) => {
  for (const tab of ["tickets", "theatres"]) revalidatePath(`/films/${filmId}/${tab}`);
  revalidatePath(`/films/${filmId}`);
};

async function readTable(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  if (name.endsWith(".xlsx") || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const { readSheet } = await import("read-excel-file/node");
    return (await readSheet(buf)) as Cell[][];
  }
  if (name.endsWith(".xls")) throw new Error("Old .xls files aren't supported. In Excel, use File → Save As → .xlsx or .csv.");
  return splitDelimited(buf.toString("utf8").replace(/^﻿/, ""));
}

/**
 * Import a ticket-sales report. Re-importing the same report (same source, report day, show
 * day, city and cinema) replaces those rows instead of double-counting them.
 */
export async function importTicketReport(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: z.coerce.number().int().positive(),
    source: z.enum(["bookmyshow", "district", "exhibitor", "other"]),
    reportDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date the report was taken").refine((d) => d <= istDay(), "The report date can't be in the future"),
    unit: z.enum(["rupees", "lakh", "crore"]),
  }).safeParse(Object.fromEntries(["filmId", "source", "reportDay", "unit"].map((k) => [k, form.get(k)])));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV or Excel file" };
  if (file.size > MAX_BYTES) return { error: "That file is over 5 MB. Split it by date and import each part." };
  const [film] = await db.select({ id: films.id }).from(films).where(eq(films.id, p.data.filmId));
  if (!film) return { error: "Film not found" };

  let table: Cell[][];
  try { table = await readTable(file); }
  catch (e) { return { error: e instanceof Error && e.message.includes("xls") ? e.message : "Couldn't read that file. Upload a .csv or .xlsx export." }; }

  const parsed = parseReport(table, p.data.unit);
  const skippedNote = parsed.skipped.slice(0, 5).map((s) => `Row ${s.line}: ${s.reason}`);
  if (!parsed.rows.length) return { error: parsed.skipped[0]?.reason ?? "No usable rows found", details: skippedNote.slice(1) };

  // Collapse duplicate keys inside the file (e.g. the same cinema listed twice) by summing.
  const merged = new Map<string, TicketRow>();
  for (const r of parsed.rows) {
    const k = `${r.showDate}|${r.city}|${r.cinema}`;
    const m = merged.get(k);
    if (!m) { merged.set(k, { ...r }); continue; }
    const sum = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
    m.tickets = sum(m.tickets, r.tickets); m.seats = sum(m.seats, r.seats); m.shows = sum(m.shows, r.shows); m.screens = sum(m.screens, r.screens); m.grossInr = sum(m.grossInr, r.grossInr);
    m.occupancyPct = m.tickets != null && m.seats ? Math.round((m.tickets / m.seats) * 1000) / 10 : m.occupancyPct ?? r.occupancyPct;
  }
  const rows = [...merged.values()];
  const { filmId, source, reportDay } = p.data;

  await db.transaction(async (tx) => {
    const [imp] = await tx.insert(ticketImports).values({
      userId: user.id, filmId, source, reportDay, fileName: file.name.slice(0, 200), rows: rows.length, skipped: parsed.skipped.length,
    }).returning({ id: ticketImports.id });
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000).map((r) => ({
        importId: imp.id, userId: user.id, filmId, source, reportDay, showDate: r.showDate, city: r.city, cinema: r.cinema,
        screens: r.screens != null ? Math.round(r.screens) : null, shows: r.shows != null ? Math.round(r.shows) : null,
        seats: r.seats != null ? Math.round(r.seats) : null, tickets: r.tickets, grossInr: r.grossInr, occupancyPct: r.occupancyPct,
      }));
      await tx.insert(ticketSales).values(chunk).onConflictDoUpdate({
        target: [ticketSales.userId, ticketSales.filmId, ticketSales.source, ticketSales.reportDay, ticketSales.showDate, ticketSales.city, ticketSales.cinema],
        set: {
          importId: imp.id, screens: sqlExcluded("screens"), shows: sqlExcluded("shows"), seats: sqlExcluded("seats"),
          tickets: sqlExcluded("tickets"), grossInr: sqlExcluded("gross_inr"), occupancyPct: sqlExcluded("occupancy_pct"),
        },
      });
    }

    // Days already shown feed the Theatres page (screens, shows, occupancy per city).
    const shown = new Map<string, { screens: number; cinemas: Set<string>; shows: number; tickets: number; seats: number; occW: number; w: number }>();
    for (const r of rows) {
      if (r.showDate > reportDay) continue;
      const k = `${r.showDate}|${r.city}`;
      const a = shown.get(k) ?? { screens: 0, cinemas: new Set<string>(), shows: 0, tickets: 0, seats: 0, occW: 0, w: 0 };
      a.screens += r.screens ?? 0; if (r.cinema) a.cinemas.add(r.cinema); a.shows += r.shows ?? 0;
      a.tickets += r.tickets ?? 0; a.seats += r.seats ?? 0;
      if (r.occupancyPct != null) { const w = r.seats ?? r.shows ?? 1; a.occW += r.occupancyPct * w; a.w += w; }
      shown.set(k, a);
    }
    for (const [k, a] of shown) {
      const [day, city] = k.split("|");
      const occ = a.seats > 0 && a.tickets > 0 ? (a.tickets / a.seats) * 100 : a.w > 0 ? a.occW / a.w : null;
      if (occ == null) continue;
      const v = { screens: a.screens || a.cinemas.size, shows: a.shows, occupancyPct: Math.round(Math.min(100, occ) * 10) / 10 };
      await tx.insert(theatreStats).values({ userId: user.id, filmId, day, city, slot: "all", ...v })
        .onConflictDoUpdate({ target: [theatreStats.userId, theatreStats.filmId, theatreStats.day, theatreStats.city, theatreStats.slot], set: v });
    }
  });

  touch(filmId);
  const cities = new Set(rows.map((r) => r.city)).size;
  const days = new Set(rows.map((r) => r.showDate)).size;
  return {
    ok: `Imported ${rows.length.toLocaleString("en-IN")} rows: ${days} show ${days === 1 ? "day" : "days"} across ${cities} ${cities === 1 ? "city" : "cities"}.${parsed.skipped.length ? ` Skipped ${parsed.skipped.length}.` : ""}`,
    details: skippedNote,
  };
}

const sqlExcluded = (col: string) => sql.raw(`excluded.${col}`);

export async function deleteTicketImport(form: FormData) {
  const user = await requireUser();
  const id = z.coerce.number().int().positive().safeParse(form.get("id"));
  if (!id.success) return;
  const [row] = await db.delete(ticketImports).where(and(eq(ticketImports.id, id.data), eq(ticketImports.userId, user.id))).returning({ filmId: ticketImports.filmId });
  if (row) touch(row.filmId);
}
