"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth";
import { getMovie } from "@/lib/sources/tmdb";
import { refreshFilm, refreshAll, upsertFilmFromTmdb } from "@/lib/pipeline/refresh";
import { createCampaignIdeas } from "@/lib/pipeline/campaign";

const Id = z.coerce.number().int().positive();
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong").slice(0, 200);

export type ActionState = { ok?: string; error?: string } | undefined;

export async function toggleWatch(form: FormData) {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const on = form.get("on") === "1";
  if (on) await db.insert(schema.watchlist).values({ userId: user.id, filmId }).onConflictDoNothing();
  else await db.delete(schema.watchlist).where(and(eq(schema.watchlist.userId, user.id), eq(schema.watchlist.filmId, filmId)));
  revalidatePath("/dashboard");
  revalidatePath("/releases");
  revalidatePath(`/films/${filmId}`);
}

export async function generateIdeas(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  // Producers get one fresh batch per film per 12 hours; admins any time.
  if (user.role !== "admin") {
    const [last] = await db.select({ at: schema.campaignIdeas.createdAt }).from(schema.campaignIdeas)
      .where(eq(schema.campaignIdeas.filmId, filmId)).orderBy(desc(schema.campaignIdeas.createdAt)).limit(1);
    if (last && Date.now() - last.at.getTime() < 12 * 3_600_000) return { error: "New ideas can be generated every 12 hours." };
  }
  try {
    const n = await createCampaignIdeas(filmId, user.id);
    revalidatePath(`/films/${filmId}`);
    return { ok: `${n} new ideas` };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ---- Admin ------------------------------------------------------------------------

export async function addFilm(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const tmdbId = Id.safeParse(form.get("tmdbId"));
  if (!tmdbId.success) return { error: "Invalid TMDB id" };
  let filmId: number;
  try {
    const film = await upsertFilmFromTmdb(await getMovie(tmdbId.data));
    await db.update(schema.films).set({ tracked: true }).where(eq(schema.films.id, film.id));
    filmId = film.id;
    await refreshFilm(film.id);
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath("/admin");
  redirect(`/films/${filmId}`);
}

export async function refreshOne(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const filmId = Id.parse(form.get("filmId"));
  const r = await refreshFilm(filmId);
  revalidatePath(`/films/${filmId}`);
  revalidatePath("/admin");
  if (r.error) return { error: r.error };
  return { ok: r.warnings.length ? `Refreshed with notes: ${r.warnings.join(" · ")}` : "Refreshed" };
}

export async function refreshEverything(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  try {
    const r = await refreshAll({ budgetMs: 50_000 });
    revalidatePath("/", "layout");
    return { ok: `Run #${r.runId}: ${r.refreshed} refreshed, ${r.remaining} left for the next run (${r.status})` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function setTracked(form: FormData) {
  await requireAdmin();
  const filmId = Id.parse(form.get("filmId"));
  await db.update(schema.films).set({ tracked: form.get("on") === "1" }).where(eq(schema.films.id, filmId));
  revalidatePath("/admin");
  revalidatePath("/releases");
}

export async function setTrailer(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const filmId = Id.parse(form.get("filmId"));
  const raw = String(form.get("trailer") ?? "").trim();
  const id = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/.exec(raw)?.[1] ?? (/^[\w-]{11}$/.test(raw) ? raw : null);
  if (!id) return { error: "Paste a YouTube link or 11-character video id" };
  await db.update(schema.films).set({ trailerYoutubeId: id }).where(eq(schema.films.id, filmId));
  await refreshFilm(filmId);
  revalidatePath(`/films/${filmId}`);
  return { ok: "Trailer updated and refreshed" };
}

const BoxOfficeInput = z.object({
  filmId: Id,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  grossCr: z.coerce.number().positive("Gross must be above 0").max(2000, "Check the figure: it should be in ₹ crore"),
  note: z.string().trim().max(200).optional(),
});

export async function saveBoxOffice(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const p = BoxOfficeInput.safeParse({ filmId: form.get("filmId"), day: form.get("day"), grossCr: form.get("grossCr"), note: form.get("note") || undefined });
  if (!p.success) return { error: p.error.issues[0].message };
  const { filmId, day, grossCr, note } = p.data;
  await db.insert(schema.boxOffice).values({ filmId, day, grossCr, note, enteredBy: admin.id })
    .onConflictDoUpdate({ target: [schema.boxOffice.filmId, schema.boxOffice.day], set: { grossCr, note, enteredBy: admin.id } });
  revalidatePath(`/films/${filmId}`);
  return { ok: `Saved ₹${grossCr} Cr for ${day}` };
}

export async function deleteBoxOffice(form: FormData) {
  await requireAdmin();
  const id = Id.parse(form.get("id"));
  const [row] = await db.delete(schema.boxOffice).where(eq(schema.boxOffice.id, id)).returning({ filmId: schema.boxOffice.filmId });
  if (row) revalidatePath(`/films/${row.filmId}`);
}

export async function setRole(form: FormData) {
  const admin = await requireAdmin();
  const userId = z.string().uuid().parse(form.get("userId"));
  if (userId === admin.id) return; // don't let admins demote themselves by accident
  const role = form.get("role") === "admin" ? "admin" : "producer";
  await db.update(schema.users).set({ role }).where(eq(schema.users.id, userId));
  revalidatePath("/admin");
}
