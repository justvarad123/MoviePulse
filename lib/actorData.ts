import "server-only";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { actorProfile, castCities, type ActorInput, type ActorProfile } from "@/lib/analytics/actors";
import { openingWeekendDays } from "@/lib/analytics/forecast";
import { daysBetween } from "@/lib/time";
import { listFilms } from "@/lib/queries";

const { actors, filmCast, actorPageviews, films, boxOffice } = schema;

/** The film's billed cast with their Wikipedia following per language. Public data, same for every producer. */
export async function castProfiles(filmId: number): Promise<ActorProfile[]> {
  const cast = await db.select({ id: actors.id, name: actors.name, billing: filmCast.billing, character: filmCast.character })
    .from(filmCast).innerJoin(actors, eq(actors.id, filmCast.actorId)).where(eq(filmCast.filmId, filmId)).orderBy(asc(filmCast.billing));
  if (!cast.length) return [];
  const rows = await db.select().from(actorPageviews).where(inArray(actorPageviews.actorId, cast.map((c) => c.id)));
  const last = rows.reduce((m, r) => (r.day > m ? r.day : m), "");
  return cast.map((c) => {
    const by = new Map<string, { views30: number; views7: number; prev7: number }>();
    for (const r of rows) {
      if (r.actorId !== c.id) continue;
      const age = daysBetween(r.day, last);
      if (age < 0 || age >= 30) continue;
      const x = by.get(r.lang) ?? { views30: 0, views7: 0, prev7: 0 };
      x.views30 += r.views; if (age < 7) x.views7 += r.views; else if (age < 14) x.prev7 += r.views;
      by.set(r.lang, x);
    }
    const input: ActorInput = { actorId: c.id, name: c.name, billing: c.billing, character: c.character, langs: [...by].map(([lang, v]) => ({ lang, ...v })) };
    return actorProfile(input);
  });
}

/** Other films in MoviePulse with the same actors: how they did on Pulse and at the opening weekend. */
export async function castHistory(filmId: number, actorIds: number[]) {
  if (!actorIds.length) return new Map<number, { filmId: number; title: string; language: string; releaseDate: string | null; pulse: number | null; openingCr: number | null; billing: number }[]>();
  const rows = await db.select({ actorId: filmCast.actorId, billing: filmCast.billing, id: films.id, title: films.title, language: films.language, releaseDate: films.releaseDate })
    .from(filmCast).innerJoin(films, eq(films.id, filmCast.filmId))
    .where(and(inArray(filmCast.actorId, actorIds), ne(filmCast.filmId, filmId)));
  const ids = [...new Set(rows.map((r) => r.id))];
  const listed = ids.length ? await listFilms({ ids }) : [];
  const box = ids.length ? await db.select().from(boxOffice).where(inArray(boxOffice.filmId, ids)) : [];
  const out = new Map<number, { filmId: number; title: string; language: string; releaseDate: string | null; pulse: number | null; openingCr: number | null; billing: number }[]>();
  for (const r of rows) {
    let openingCr: number | null = null;
    if (r.releaseDate) {
      const days = new Set(openingWeekendDays(r.releaseDate));
      const ow = box.filter((b) => b.filmId === r.id && days.has(b.day));
      if (ow.length) openingCr = Math.round(ow.reduce((a, b) => a + b.grossCr, 0) * 100) / 100;
    }
    const list = out.get(r.actorId) ?? [];
    list.push({ filmId: r.id, title: r.title, language: r.language, releaseDate: r.releaseDate, pulse: listed.find((f) => f.id === r.id)?.latest?.pulse ?? null, openingCr, billing: r.billing });
    out.set(r.actorId, list);
  }
  return out;
}

/** Cast pull per reference city, for the growth engine. Empty when the cast has no data. */
export async function castPullByCity(filmId: number, language: string) {
  const profiles = await castProfiles(filmId);
  return new Map(castCities(profiles, language).map((c) => [c.city, c.pull]));
}
