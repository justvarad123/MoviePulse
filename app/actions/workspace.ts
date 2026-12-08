"use server";

import { revalidatePath } from "next/cache";
import { newCode } from "@/lib/codes";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { DEFAULT_TERMS, REVENUE_KINDS } from "@/lib/analytics/finance";
import { CHANNELS, optimize, type Objective } from "@/lib/analytics/optimizer";
import { normalizeCity } from "@/lib/analytics/markets";
import { filmWithMarkets, channelPerformance } from "@/lib/workspace";
import { istDay } from "@/lib/time";
import { destinationAllowed, linkAllowedHosts } from "@/lib/env";

export type ActionState = { ok?: string; error?: string } | undefined;

const Id = z.coerce.number().int().positive();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const Money = (max: number, label: string) => z.coerce.number().min(0, `${label} can't be negative`).max(max, `Check ${label.toLowerCase()}: it looks too large`);
const opt = (v: FormDataEntryValue | null) => (v == null || String(v).trim() === "" ? undefined : String(v).trim());
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form";
const {
  filmFinancials, costLines, revenueLines, campaigns, campaignMetrics, funnelEntries, theatreStats, competitorSets, competitorActivities, films,
} = schema;

const touch = (filmId: number, tab?: string) => {
  revalidatePath(`/films/${filmId}${tab ? `/${tab}` : ""}`);
  revalidatePath("/dashboard");
};

async function filmExists(id: number) {
  const [f] = await db.select({ id: films.id }).from(films).where(eq(films.id, id));
  return !!f;
}

// ---- Profitability -----------------------------------------------------------------------

/** The two-number start from the brief: production budget and marketing budget. */
export async function quickSetup(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ filmId: Id, production: Money(5000, "Production budget"), marketing: Money(2000, "Marketing budget") })
    .safeParse({ filmId: form.get("filmId"), production: form.get("production"), marketing: form.get("marketing") });
  if (!p.success) return { error: first(p.error) };
  const { filmId, production, marketing } = p.data;
  if (!(await filmExists(filmId))) return { error: "Film not found" };
  await db.insert(filmFinancials).values({ userId: user.id, filmId, terms: DEFAULT_TERMS }).onConflictDoNothing();
  await db.insert(costLines).values([
    { userId: user.id, filmId, category: "Production", label: "Production budget", plannedCr: production },
    { userId: user.id, filmId, category: "Marketing (P&A)", label: "Marketing budget", plannedCr: marketing },
  ]);
  touch(filmId, "money");
  return { ok: `Investment set at ₹${(production + marketing).toFixed(2)} Cr` };
}

const TermsForm = z.object({
  filmId: Id,
  gstPct: z.coerce.number().min(0).max(40),
  w1: z.coerce.number().min(0).max(100), w2: z.coerce.number().min(0).max(100), w3: z.coerce.number().min(0).max(100), w4: z.coerce.number().min(0).max(100),
  commission: z.coerce.number().min(0).max(50),
  worst: z.coerce.number().min(1).max(10), expected: z.coerce.number().min(1).max(10), best: z.coerce.number().min(1).max(15),
  ticket: z.coerce.number().min(30).max(3000),
  expectedLifetimeCr: Money(5000, "Expected lifetime gross").optional(),
});

export async function saveTerms(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const g = (k: string) => form.get(k);
  const p = TermsForm.safeParse({
    filmId: g("filmId"), gstPct: g("gstPct"), w1: g("w1"), w2: g("w2"), w3: g("w3"), w4: g("w4"), commission: g("commission"),
    worst: g("worst"), expected: g("expected"), best: g("best"), ticket: g("ticket"), expectedLifetimeCr: opt(g("expectedLifetimeCr")),
  });
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  if (!(d.worst <= d.expected && d.expected <= d.best)) return { error: "Multiples should rise from worst to best" };
  const terms = {
    gstPct: d.gstPct, distributorSharePct: [d.w1, d.w2, d.w3, d.w4], weekCurve: DEFAULT_TERMS.weekCurve,
    distributorCommissionPct: d.commission, lifetimeMultiple: { worst: d.worst, expected: d.expected, best: d.best }, avgTicketPrice: d.ticket,
  };
  await db.insert(filmFinancials).values({ userId: user.id, filmId: d.filmId, terms, expectedLifetimeCr: d.expectedLifetimeCr ?? null })
    .onConflictDoUpdate({ target: [filmFinancials.userId, filmFinancials.filmId], set: { terms, expectedLifetimeCr: d.expectedLifetimeCr ?? null, updatedAt: new Date() } });
  touch(d.filmId, "money");
  return { ok: "Assumptions saved" };
}

export async function addCost(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, category: z.string().min(1).max(60), label: z.string().trim().min(1, "Add a label").max(120),
    plannedCr: Money(5000, "Planned amount"), actualCr: Money(5000, "Actual amount").optional(),
  }).safeParse({ filmId: form.get("filmId"), category: form.get("category"), label: form.get("label"), plannedCr: form.get("plannedCr"), actualCr: opt(form.get("actualCr")) });
  if (!p.success) return { error: first(p.error) };
  if (!(await filmExists(p.data.filmId))) return { error: "Film not found" };
  await db.insert(filmFinancials).values({ userId: user.id, filmId: p.data.filmId, terms: DEFAULT_TERMS }).onConflictDoNothing();
  await db.insert(costLines).values({ ...p.data, userId: user.id, actualCr: p.data.actualCr ?? null });
  touch(p.data.filmId, "money");
  return { ok: `Added ${p.data.label}` };
}

export async function setCostActual(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ id: Id, actualCr: Money(5000, "Actual amount").optional() }).safeParse({ id: form.get("id"), actualCr: opt(form.get("actualCr")) });
  if (!p.success) return { error: first(p.error) };
  const [row] = await db.update(costLines).set({ actualCr: p.data.actualCr ?? null })
    .where(and(eq(costLines.id, p.data.id), eq(costLines.userId, user.id))).returning({ filmId: costLines.filmId });
  if (row) touch(row.filmId, "money");
  return { ok: "Updated" };
}

export async function deleteCost(form: FormData) {
  const user = await requireUser();
  const [row] = await db.delete(costLines).where(and(eq(costLines.id, Id.parse(form.get("id"))), eq(costLines.userId, user.id))).returning({ filmId: costLines.filmId });
  if (row) touch(row.filmId, "money");
}

export async function addRevenue(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, kind: z.enum(Object.keys(REVENUE_KINDS) as [string, ...string[]]), label: z.string().trim().max(120).optional(),
    amountCr: Money(5000, "Amount"), status: z.enum(["expected", "signed", "received"]), partnerId: Id.optional(),
  }).safeParse({ filmId: form.get("filmId"), kind: form.get("kind"), label: opt(form.get("label")), amountCr: form.get("amountCr"), status: form.get("status"), partnerId: opt(form.get("partnerId")) });
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  if (!(await filmExists(d.filmId))) return { error: "Film not found" };
  await db.insert(filmFinancials).values({ userId: user.id, filmId: d.filmId, terms: DEFAULT_TERMS }).onConflictDoNothing();
  await db.insert(revenueLines).values({
    userId: user.id, filmId: d.filmId, kind: d.kind, label: d.label || REVENUE_KINDS[d.kind as keyof typeof REVENUE_KINDS],
    amountCr: d.amountCr, status: d.status as "expected" | "signed" | "received", partnerId: d.partnerId ?? null,
  });
  touch(d.filmId, "money");
  return { ok: "Revenue line added" };
}

export async function setRevenueStatus(form: FormData) {
  const user = await requireUser();
  const status = z.enum(["expected", "signed", "received"]).parse(form.get("status"));
  const [row] = await db.update(revenueLines).set({ status })
    .where(and(eq(revenueLines.id, Id.parse(form.get("id"))), eq(revenueLines.userId, user.id))).returning({ filmId: revenueLines.filmId });
  if (row) touch(row.filmId, "money");
}

export async function deleteRevenue(form: FormData) {
  const user = await requireUser();
  const [row] = await db.delete(revenueLines).where(and(eq(revenueLines.id, Id.parse(form.get("id"))), eq(revenueLines.userId, user.id))).returning({ filmId: revenueLines.filmId });
  if (row) touch(row.filmId, "money");
}

// ---- Markets & theatres ------------------------------------------------------------------

export async function setPanIndia(form: FormData) {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const on = form.get("on") === "1";
  await db.insert(filmFinancials).values({ userId: user.id, filmId, terms: DEFAULT_TERMS, panIndia: on })
    .onConflictDoUpdate({ target: [filmFinancials.userId, filmFinancials.filmId], set: { panIndia: on } });
  revalidatePath(`/films/${filmId}`, "layout");
}

export async function saveTheatreStat(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, day: Day, city: z.string().trim().min(2, "Add a city").max(60),
    slot: z.enum(["all", "morning", "afternoon", "evening", "night"]),
    screens: z.coerce.number().int().min(0).max(5000), shows: z.coerce.number().int().min(0).max(50000),
    occupancyPct: z.coerce.number().min(0).max(100, "Occupancy is a percentage"),
  }).safeParse(Object.fromEntries(["filmId", "day", "city", "slot", "screens", "shows", "occupancyPct"].map((k) => [k, form.get(k)])));
  if (!p.success) return { error: first(p.error) };
  const d = { ...p.data, city: normalizeCity(p.data.city) };
  await db.insert(theatreStats).values({ ...d, userId: user.id })
    .onConflictDoUpdate({ target: [theatreStats.userId, theatreStats.filmId, theatreStats.day, theatreStats.city, theatreStats.slot], set: { screens: d.screens, shows: d.shows, occupancyPct: d.occupancyPct } });
  touch(d.filmId, "theatres");
  return { ok: `Saved ${d.city}` };
}

export async function deleteTheatreStat(form: FormData) {
  const user = await requireUser();
  const [row] = await db.delete(theatreStats).where(and(eq(theatreStats.id, Id.parse(form.get("id"))), eq(theatreStats.userId, user.id))).returning({ filmId: theatreStats.filmId });
  if (row) touch(row.filmId, "theatres");
}

// ---- Campaigns ---------------------------------------------------------------------------


const Url = z.string().trim().max(500)
  .refine((u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:"; } catch { return false; } }, "Use a full https:// link")
  .refine(destinationAllowed, `Booking links must point to: ${linkAllowedHosts.join(", ") || "any site"}`);

export async function createCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, name: z.string().trim().min(2, "Name the campaign").max(120), channel: z.string().min(1).max(40),
    city: z.string().trim().max(60).optional(), partnerId: Id.optional(), plannedLakh: Money(10000, "Planned budget"),
    destinationUrl: Url.optional(), variantGroup: z.string().trim().max(60).optional(), creative: z.string().trim().max(300).optional(),
    deliverablesTotal: z.coerce.number().int().min(0).max(500).optional(), startDay: Day.optional(), endDay: Day.optional(),
  }).safeParse({
    filmId: form.get("filmId"), name: form.get("name"), channel: form.get("channel"), city: opt(form.get("city")), partnerId: opt(form.get("partnerId")),
    plannedLakh: form.get("plannedLakh") || 0, destinationUrl: opt(form.get("destinationUrl")), variantGroup: opt(form.get("variantGroup")),
    creative: opt(form.get("creative")), deliverablesTotal: opt(form.get("deliverablesTotal")), startDay: opt(form.get("startDay")), endDay: opt(form.get("endDay")),
  });
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  if (!(await filmExists(d.filmId))) return { error: "Film not found" };
  await db.insert(campaigns).values({
    ...d, userId: user.id, city: d.city ? normalizeCity(d.city) : null, trackingCode: newCode(), status: "approved",
    deliverablesTotal: d.deliverablesTotal ?? 0, source: "manual",
  });
  touch(d.filmId, "campaigns");
  return { ok: `Created ${d.name}` };
}

export async function updateCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    id: Id, status: z.enum(["draft", "approved", "live", "done"]), spentLakh: Money(10000, "Spend"), plannedLakh: Money(10000, "Planned budget"),
    deliverablesDone: z.coerce.number().int().min(0).max(500), destinationUrl: Url.optional(),
  }).safeParse({ id: form.get("id"), status: form.get("status"), spentLakh: form.get("spentLakh") || 0, plannedLakh: form.get("plannedLakh") || 0, deliverablesDone: form.get("deliverablesDone") || 0, destinationUrl: opt(form.get("destinationUrl")) });
  if (!p.success) return { error: first(p.error) };
  const { id, ...set } = p.data;
  const [row] = await db.update(campaigns).set({ ...set, destinationUrl: set.destinationUrl ?? null })
    .where(and(eq(campaigns.id, id), eq(campaigns.userId, user.id))).returning({ filmId: campaigns.filmId });
  if (!row) return { error: "Campaign not found" };
  touch(row.filmId, "campaigns");
  return { ok: "Saved" };
}

export async function logMetrics(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    campaignId: Id, day: Day, impressions: z.coerce.number().int().min(0).max(1e10), engagements: z.coerce.number().int().min(0).max(1e10),
    bookings: z.coerce.number().int().min(0).max(1e8), ticketRevenueLakh: Money(100000, "Ticket revenue").optional(),
  }).safeParse({
    campaignId: form.get("campaignId"), day: form.get("day"), impressions: form.get("impressions") || 0, engagements: form.get("engagements") || 0,
    bookings: form.get("bookings") || 0, ticketRevenueLakh: opt(form.get("ticketRevenueLakh")),
  });
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  const [c] = await db.select({ filmId: campaigns.filmId }).from(campaigns).where(and(eq(campaigns.id, d.campaignId), eq(campaigns.userId, user.id)));
  if (!c) return { error: "Campaign not found" };
  const set = { impressions: d.impressions, engagements: d.engagements, bookings: d.bookings, ticketRevenueLakh: d.ticketRevenueLakh ?? null };
  await db.insert(campaignMetrics).values({ campaignId: d.campaignId, day: d.day, ...set })
    .onConflictDoUpdate({ target: [campaignMetrics.campaignId, campaignMetrics.day], set });
  touch(c.filmId, "campaigns");
  return { ok: `Logged ${d.day}` };
}

export async function deleteCampaign(form: FormData) {
  const user = await requireUser();
  const [row] = await db.delete(campaigns).where(and(eq(campaigns.id, Id.parse(form.get("id"))), eq(campaigns.userId, user.id))).returning({ filmId: campaigns.filmId });
  if (row) touch(row.filmId, "campaigns");
}

const PlanInput = z.object({
  filmId: Id, budgetLakh: z.coerce.number().min(1, "Budget must be at least ₹1 lakh").max(10000),
  objective: z.enum(["awareness", "conversion", "balanced"]), cities: z.array(z.string()).min(1, "Pick at least one city").max(12),
});

async function parsePlanForm(form: FormData) {
  return PlanInput.safeParse({ filmId: form.get("filmId"), budgetLakh: form.get("budgetLakh"), objective: form.get("objective"), cities: form.getAll("cities").map(String) });
}

/** Optimizer → draft campaigns: one per channel and city, with tracking links ready. */
export async function createFromAllocation(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = await parsePlanForm(form);
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  const fm = await filmWithMarkets(user.id, d.filmId);
  if (!fm) return { error: "Film not found" };
  const chosen = d.cities.map((c) => fm.markets.find((m) => m.city === c)).filter((x) => !!x);
  const alloc = optimize({ budgetLakh: d.budgetLakh, objective: d.objective as Objective, genres: fm.film.genres, language: fm.film.language, cities: chosen, performance: await channelPerformance(user.id) });
  const rows = [];
  for (const r of alloc.rows) for (const c of r.cities)
    rows.push({ userId: user.id, filmId: d.filmId, name: `${CHANNELS[r.channel].label} · ${c.city}`, channel: r.channel, city: c.city, plannedLakh: c.lakh, trackingCode: newCode(), status: "draft" as const, source: "optimizer" as const });
  if (!rows.length) return { error: "Nothing to create" };
  await db.insert(campaigns).values(rows);
  touch(d.filmId, "campaigns");
  return { ok: `${rows.length} draft campaigns created. Review them in Campaigns, add booking links and approve.` };
}

export async function approveDrafts(form: FormData) {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const ids = form.getAll("ids").map((x) => Id.parse(x));
  if (!ids.length) return;
  await db.update(campaigns).set({ status: "approved" })
    .where(and(eq(campaigns.userId, user.id), eq(campaigns.filmId, filmId), eq(campaigns.status, "draft"), inArray(campaigns.id, ids)));
  touch(filmId, "campaigns");
}

// ---- Funnel ------------------------------------------------------------------------------

export async function saveFunnelEntry(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, day: Day, stage: z.enum(["retention", "visits", "tickets"]), city: z.string().trim().max(60).optional(),
    value: z.coerce.number().min(0).max(1e9),
  }).safeParse({ filmId: form.get("filmId"), day: form.get("day") || istDay(), stage: form.get("stage"), city: opt(form.get("city")), value: form.get("value") });
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  if (d.stage === "retention" && d.value > 100) return { error: "Watch-through is a percentage (0–100)" };
  const city = d.city ? normalizeCity(d.city) : "";
  await db.insert(funnelEntries).values({ userId: user.id, filmId: d.filmId, day: d.day, stage: d.stage, city, value: d.value })
    .onConflictDoUpdate({ target: [funnelEntries.userId, funnelEntries.filmId, funnelEntries.day, funnelEntries.stage, funnelEntries.city], set: { value: d.value } });
  touch(d.filmId, "funnel");
  return { ok: "Saved" };
}

export async function deleteFunnelEntry(form: FormData) {
  const user = await requireUser();
  const [row] = await db.delete(funnelEntries).where(and(eq(funnelEntries.id, Id.parse(form.get("id"))), eq(funnelEntries.userId, user.id))).returning({ filmId: funnelEntries.filmId });
  if (row) touch(row.filmId, "funnel");
}

// ---- Competitors -------------------------------------------------------------------------

export async function toggleCompetitor(form: FormData) {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const competitorId = Id.parse(form.get("competitorId"));
  if (filmId === competitorId) return;
  if (form.get("on") === "1") await db.insert(competitorSets).values({ userId: user.id, filmId, competitorId }).onConflictDoNothing();
  else await db.delete(competitorSets).where(and(eq(competitorSets.userId, user.id), eq(competitorSets.filmId, filmId), eq(competitorSets.competitorId, competitorId)));
  touch(filmId, "competitors");
}

export async function logActivity(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, competitorId: Id, day: Day, channel: z.string().min(1).max(40), description: z.string().trim().min(4, "Describe what they did").max(300),
  }).safeParse(Object.fromEntries(["filmId", "competitorId", "day", "channel", "description"].map((k) => [k, form.get(k)])));
  if (!p.success) return { error: first(p.error) };
  const d = p.data;
  await db.insert(competitorActivities).values({ userId: user.id, filmId: d.competitorId, day: d.day, channel: d.channel, description: d.description });
  touch(d.filmId, "competitors");
  return { ok: "Logged" };
}

export async function deleteActivity(form: FormData) {
  const user = await requireUser();
  await db.delete(competitorActivities).where(and(eq(competitorActivities.id, Id.parse(form.get("id"))), eq(competitorActivities.userId, user.id)));
  touch(Id.parse(form.get("filmId")), "competitors");
}
