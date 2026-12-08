"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { newCode } from "@/lib/codes";
import { growthInputs } from "@/lib/growthData";
import { normalizeCity } from "@/lib/analytics/markets";
import { SEGMENT_INFO, suggestControl } from "@/lib/analytics/cage";
import { addDays, daysBetween, istDay } from "@/lib/time";

export type ActionState = { ok?: string; error?: string } | undefined;

const { campaigns, experiments } = schema;
const Id = z.coerce.number().int().positive();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date");
const refresh = (filmId: number) => { revalidatePath(`/films/${filmId}/growth`); revalidatePath(`/films/${filmId}/campaigns`); };

/**
 * Turn a recommended option into a proposed test: a draft campaign with a tracking link in the
 * test city, plus a control city where nothing runs. Nothing is approved or spent until the
 * producer approves it.
 */
export async function proposeTest(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ filmId: Id, option: z.string().max(120) }).safeParse({ filmId: form.get("filmId"), option: form.get("option") });
  if (!p.success) return { error: "Pick an option" };
  const g = await growthInputs(user.id, p.data.filmId);
  if (!g) return { error: "Film not found" };
  const [tacticId, city, segment] = p.data.option.split("|");
  // Recomputed on the server: the client only names the option, never the amounts.
  const o = g.options.find((x) => x.tactic.id === tacticId && x.city === city && x.segment === segment);
  if (!o) return { error: "That option is no longer recommended. Reload the page." };
  const testCity = g.cities.find((c) => c.d.city === o.city)!;
  const exclude = new Set(g.options.map((x) => x.city));
  for (const t of g.tests) if (t.status !== "stopped") { exclude.add(t.testCity); exclude.add(t.controlCity); }
  const control = suggestControl(testCity.e, g.evidence, exclude);
  if (!control) return { error: "No similar city is free to act as a control." };

  const name = `${o.tactic.name} · ${o.city}`;
  const dup = await db.select({ id: experiments.id }).from(experiments)
    .where(and(eq(experiments.userId, user.id), eq(experiments.filmId, p.data.filmId), eq(experiments.name, name), eq(experiments.status, "pending")));
  if (dup.length) return { ok: "This test is already waiting for your approval below." };

  const today = istDay();
  const start = addDays(today, 1);
  const release = g.film.releaseDate;
  const lastDay = release && daysBetween(start, release) > 3 ? addDays(release, -1) : addDays(start, 13);
  const end = daysBetween(start, lastDay) > 13 ? addDays(start, 13) : lastDay;
  const [camp] = await db.insert(campaigns).values({
    userId: user.id, filmId: p.data.filmId, name, channel: o.tactic.channel, city: o.city, plannedLakh: o.spendLakh, startDay: start, endDay: end,
    trackingCode: newCode(), status: "draft", source: "growth",
    notes: `Growth test for ${SEGMENT_INFO[o.segment].label.toLowerCase()} (control: ${control.city}). ${o.tactic.how} Success metric: ${o.metric}.`.slice(0, 1000),
  }).returning({ id: campaigns.id });
  await db.insert(experiments).values({
    userId: user.id, filmId: p.data.filmId, campaignId: camp.id, name, segment: o.segment, channel: o.tactic.channel,
    hypothesis: `${o.tactic.name} raises ${o.objective === "Awareness" ? "search buzz" : "bookings"} among ${SEGMENT_INFO[o.segment].label.toLowerCase()} in ${o.city}.`,
    testCity: o.city, controlCity: control.city, metric: o.objective === "Ticket conversion" && g.pull.sources.tickets ? "bookings" : "buzz",
    budgetLakh: o.spendLakh, startDay: start, endDay: end, predictedTickets: o.impact.tickets, features: testCity.cos.parts, status: "pending",
  });
  refresh(p.data.filmId);
  return { ok: `Test set up: ${o.city} vs ${control.city}. It's waiting for your approval below.` };
}

/** Producer sign-off: approves the test and its campaign together. */
export async function decideTest(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ filmId: Id, id: Id, decision: z.enum(["approve", "stop"]) }).safeParse({ filmId: form.get("filmId"), id: form.get("id"), decision: form.get("decision") });
  if (!p.success) return { error: "Check the form" };
  const [x] = await db.select().from(experiments).where(and(eq(experiments.id, p.data.id), eq(experiments.userId, user.id), eq(experiments.filmId, p.data.filmId)));
  if (!x) return { error: "Test not found" };
  const approve = p.data.decision === "approve";
  await db.update(experiments).set(approve ? { status: "approved", approvedAt: new Date() } : { status: "stopped" }).where(eq(experiments.id, x.id));
  if (x.campaignId) await db.update(campaigns).set({ status: approve ? "approved" : "done" }).where(and(eq(campaigns.id, x.campaignId), eq(campaigns.userId, user.id)));
  refresh(p.data.filmId);
  return { ok: approve ? "Approved. Measuring from today against the control city." : "Test stopped." };
}

/** A test the producer designs themselves, e.g. for a campaign run outside MoviePulse. */
export async function addTest(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, name: z.string().trim().min(3, "Name the test").max(120), channel: z.string().trim().min(2).max(40),
    testCity: z.string().trim().min(2).max(60), controlCity: z.string().trim().min(2).max(60), metric: z.enum(["buzz", "bookings"]),
    budgetLakh: z.coerce.number().min(0).max(5000), startDay: Day, endDay: Day,
  }).safeParse(Object.fromEntries(["filmId", "name", "channel", "testCity", "controlCity", "metric", "budgetLakh", "startDay", "endDay"].map((k) => [k, form.get(k)])));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  const d = p.data;
  const testCity = normalizeCity(d.testCity), controlCity = normalizeCity(d.controlCity);
  if (testCity === controlCity) return { error: "The control city must be different from the test city." };
  if (d.endDay < d.startDay) return { error: "The end date is before the start date." };
  await db.insert(experiments).values({
    userId: user.id, filmId: d.filmId, name: d.name, channel: d.channel, testCity, controlCity, metric: d.metric,
    budgetLakh: d.budgetLakh, startDay: d.startDay, endDay: d.endDay, status: "approved", approvedAt: new Date(),
  });
  refresh(d.filmId);
  return { ok: "Test added. Results appear as data comes in." };
}
