"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { askClaudeTool } from "@/lib/sources/claude";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { fmtTime } from "@/lib/analytics/reaction";
import { optimize, CHANNELS, type Objective, type Allocation } from "@/lib/analytics/optimizer";
import { shortlistCreators, type Creator } from "@/lib/analytics/partners";
import { promoTimeline } from "@/lib/analytics/release";
import { SEGMENTS } from "@/lib/analytics/markets";
import { DIAGNOSES } from "@/lib/analytics/pull";
import { pullInputs } from "@/lib/pullData";
import { filmWithMarkets, channelPerformance, listPartners, getCampaigns } from "@/lib/workspace";
import { newCode } from "@/lib/codes";

export type ActionState = { ok?: string; error?: string } | undefined;
const Id = z.coerce.number().int().positive();
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong").slice(0, 200);
const { aiOutputs, campaigns, partners } = schema;

/** Shared, grounded description of the film for every prompt. */
function filmBrief(fm: NonNullable<Awaited<ReturnType<typeof filmWithMarkets>>>) {
  return {
    title: fm.film.title, language: LANGUAGE_NAMES[fm.film.language] ?? fm.film.language, genres: fm.film.genres,
    releaseDate: fm.film.releaseDate, daysToRelease: fm.daysToRelease, overview: fm.film.overview,
    pulse: fm.latest?.pulse ?? null, trailerViews: fm.latest?.trailerViews ?? null,
    sentiment: fm.latest?.sentimentPos != null ? { positive: fm.latest.sentimentPos, negative: fm.latest.sentimentNeg } : null,
    trailerMoments: (fm.reaction?.moments ?? []).map((m) => ({ at: fmtTime(m.atSec), label: m.label, shareOfMentions: m.share })),
    buzzingCities: fm.cities.slice(0, 6),
    lowHypeBigMarkets: fm.markets.filter((m) => m.segment === "grow").slice(0, 5).map((m) => m.city),
  };
}

const SYSTEM = "You are a film marketing strategist for Indian theatrical releases. Use only the data provided and name the signal behind each recommendation. Be concrete and practical; no hype.";

// ---- Trailer & promotional content optimizer ----------------------------------------------

const TrailerAdvice = z.object({
  hooks: z.array(z.object({ moment: z.string().max(20), why: z.string().max(300) })).max(5),
  shorts: z.array(z.object({ title: z.string().max(100), hook: z.string().max(300), platform: z.string().max(40), durationSec: z.number().int().min(5).max(180) })).min(1).max(6),
  thumbnails: z.array(z.object({ concept: z.string().max(200), text: z.string().max(40) })).max(4),
  titles: z.array(z.string().max(100)).max(4),
  description: z.string().max(1200),
  abTests: z.array(z.object({ name: z.string().max(80), a: z.string().max(200), b: z.string().max(200), metric: z.string().max(60) })).max(4),
});
export type TrailerAdviceT = z.infer<typeof TrailerAdvice>;

export async function generateTrailerAdvice(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const fm = await filmWithMarkets(user.id, filmId);
  if (!fm) return { error: "Film not found" };
  if (!fm.latest) return { error: "Advice needs trailer data first" };
  const topComments = fm.reaction?.moments.map((m) => m.label) ?? [];
  try {
    const { data, model } = await askClaudeTool({
      system: SYSTEM, toolName: "save_trailer_advice", description: "Save actionable trailer and promotional content advice.", parse: TrailerAdvice,
      user: `Film data (JSON):\n${JSON.stringify({ ...filmBrief(fm), mostMentionedMoments: topComments }, null, 2)}\n\nRecommend how to cut short-form promos from the trailer's strongest moments, thumbnail concepts, YouTube title and description options, and A/B tests to run.`,
      inputSchema: {
        type: "object", required: ["hooks", "shorts", "thumbnails", "titles", "description", "abTests"],
        properties: {
          hooks: { type: "array", maxItems: 5, items: { type: "object", required: ["moment", "why"], properties: { moment: { type: "string", description: "Timestamp like 1:42" }, why: { type: "string" } } } },
          shorts: { type: "array", minItems: 2, maxItems: 6, items: { type: "object", required: ["title", "hook", "platform", "durationSec"], properties: { title: { type: "string" }, hook: { type: "string", description: "What the first 3 seconds show and say" }, platform: { type: "string" }, durationSec: { type: "integer" } } } },
          thumbnails: { type: "array", maxItems: 4, items: { type: "object", required: ["concept", "text"], properties: { concept: { type: "string" }, text: { type: "string", description: "Overlay text, 2–4 words" } } } },
          titles: { type: "array", maxItems: 4, items: { type: "string" } },
          description: { type: "string" },
          abTests: { type: "array", maxItems: 4, items: { type: "object", required: ["name", "a", "b", "metric"], properties: { name: { type: "string" }, a: { type: "string" }, b: { type: "string" }, metric: { type: "string" } } } },
        },
      },
    });
    await db.insert(aiOutputs).values({ userId: user.id, filmId, kind: "trailer", content: data, model });
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/films/${filmId}/trailer`);
  return { ok: "New recommendations ready" };
}

// ---- Partner proposals -------------------------------------------------------------------

const CreatorProposal = z.object({ subject: z.string().max(150), message: z.string().max(2500), deliverables: z.array(z.string().max(200)).max(8), suggestedFee: z.string().max(60) });
const BrandProposal = z.object({ subject: z.string().max(150), pitch: z.string().max(2500), activations: z.array(z.string().max(250)).max(8), valueExchange: z.string().max(400) });

export async function generateProposal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const filmId = Id.parse(form.get("filmId"));
  const partnerId = Id.parse(form.get("partnerId"));
  const fm = await filmWithMarkets(user.id, filmId);
  const [p] = await db.select().from(partners).where(eq(partners.id, partnerId));
  if (!fm || !p) return { error: "Not found" };
  const brand = p.kind === "brand";
  const partner = { name: p.name, kind: p.kind, cities: p.cities, languages: p.languages, categories: p.categories, audienceTags: p.audienceTags, followers: p.followers, avgViews: p.avgViews, costLakh: [p.costLakhMin, p.costLakhMax] };
  try {
    const { data, model } = brand
      ? await askClaudeTool({
          system: SYSTEM, toolName: "save_brand_proposal", description: "Save a sponsorship proposal.", parse: BrandProposal,
          user: `Film (JSON):\n${JSON.stringify(filmBrief(fm), null, 2)}\n\nBrand (JSON):\n${JSON.stringify(partner)}\n\nDraft a short co-promotion / sponsorship proposal from the producer to this brand: subject line, pitch, 3–5 concrete activations (product placement, co-branded content, regional events, offers), and the value exchange.`,
          inputSchema: { type: "object", required: ["subject", "pitch", "activations", "valueExchange"], properties: { subject: { type: "string" }, pitch: { type: "string" }, activations: { type: "array", items: { type: "string" } }, valueExchange: { type: "string" } } },
        })
      : await askClaudeTool({
          system: SYSTEM, toolName: "save_creator_proposal", description: "Save a creator collaboration proposal.", parse: CreatorProposal,
          user: `Film (JSON):\n${JSON.stringify(filmBrief(fm), null, 2)}\n\nCreator (JSON):\n${JSON.stringify(partner)}\n\nDraft a collaboration message from the producer's team to this creator, in English with a light touch of their language if natural: subject, message, deliverables (with dates relative to release), and a fee suggestion within their range.`,
          inputSchema: { type: "object", required: ["subject", "message", "deliverables", "suggestedFee"], properties: { subject: { type: "string" }, message: { type: "string" }, deliverables: { type: "array", items: { type: "string" } }, suggestedFee: { type: "string" } } },
        });
    await db.insert(aiOutputs).values({ userId: user.id, filmId, kind: brand ? "brand_proposal" : "creator_proposal", inputs: { partnerId, partnerName: p.name }, content: data, model });
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/films/${filmId}/partners`);
  return { ok: `Proposal for ${p.name} ready below` };
}

// ---- AI Marketing Autopilot --------------------------------------------------------------

const Strategy = z.object({
  summary: z.string().max(1500),
  segments: z.array(z.object({ name: z.string().max(80), cities: z.array(z.string().max(60)).max(8), insight: z.string().max(400) })).max(5),
  briefs: z.array(z.object({ channel: z.string().max(60), format: z.string().max(80), hook: z.string().max(300), message: z.string().max(400) })).max(8),
  risks: z.array(z.string().max(300)).max(5),
});
export type AutopilotPlan = {
  goal: string; objective: Objective; budgetLakh: number; cities: string[];
  segments: { city: string; segment: string; potential: number; buzz: number | null; action: string }[];
  allocation: Allocation;
  shortlist: { id: number; name: string; score: number; why: string[]; flags: string[]; costLakh: string }[];
  timeline: { day: string; offset: number; title: string; detail: string }[];
  strategy: z.infer<typeof Strategy> | null; strategyError?: string;
};

export async function runAutopilot(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id, goal: z.string().trim().min(10, "Describe the goal in a sentence").max(600),
    budgetLakh: z.coerce.number().min(1, "Budget must be at least ₹1 lakh").max(10000),
    objective: z.enum(["awareness", "conversion", "balanced"]), cities: z.array(z.string()).min(1, "Pick at least one city").max(10),
  }).safeParse({ filmId: form.get("filmId"), goal: form.get("goal"), budgetLakh: form.get("budgetLakh"), objective: form.get("objective"), cities: form.getAll("cities").map(String) });
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  const fm = await filmWithMarkets(user.id, d.filmId);
  if (!fm) return { error: "Film not found" };

  // 1. Analyse markets and segments  2. Allocate budget  3. Shortlist creators  4. Calendar
  const chosen = d.cities.map((c) => fm.markets.find((m) => m.city === c)).filter((x) => !!x);
  const allocation = optimize({ budgetLakh: d.budgetLakh, objective: d.objective, genres: fm.film.genres, language: fm.film.language, cities: chosen, performance: await channelPerformance(user.id) });
  const creators = (await listPartners("creator")) as unknown as Creator[];
  const influencerBudget = allocation.rows.find((r) => r.channel === "influencers")?.lakh;
  const shortlist = shortlistCreators(creators, fm.film, d.cities, influencerBudget).filter((s) => s.score >= 30).slice(0, 6).map((s) => ({
    id: s.creator.id, name: s.creator.name, score: s.score, why: s.why, flags: s.flags,
    costLakh: s.creator.costLakhMin != null ? `₹${s.creator.costLakhMin}${s.creator.costLakhMax ? `–${s.creator.costLakhMax}` : ""}L` : "ask",
  }));
  const timeline = fm.film.releaseDate
    ? promoTimeline(fm.film.releaseDate, chosen.filter((c) => c.segment === "grow").map((c) => c.city), chosen.filter((c) => c.segment !== "grow").map((c) => c.city))
    : [];
  // Use the Pull Engine's diagnosis for each city, so the plan addresses why the city is cold.
  const pull = await pullInputs(user.id, d.filmId);
  const segments = chosen.map((c) => {
    const dx = pull?.diagnosed.find((x) => x.city === c.city);
    return dx
      ? { city: c.city, segment: DIAGNOSES[dx.diagnosis].label, potential: c.potential, buzz: c.buzz, action: `${DIAGNOSES[dx.diagnosis].meaning} Evidence: ${dx.evidence.slice(0, 3).join("; ")}.` }
      : { city: c.city, segment: SEGMENTS[c.segment].label, potential: c.potential, buzz: c.buzz, action: SEGMENTS[c.segment].action };
  });

  // 5. Strategy and content briefs from Claude, if configured.
  let strategy: AutopilotPlan["strategy"] = null;
  let strategyError: string | undefined;
  let model: string | null = null;
  try {
    const r = await askClaudeTool({
      system: SYSTEM, toolName: "save_marketing_plan", description: "Save the marketing strategy.", parse: Strategy, maxTokens: 3000,
      user: `Producer's goal: ${d.goal}\n\nFilm (JSON):\n${JSON.stringify(filmBrief(fm), null, 2)}\n\nCity segments (JSON):\n${JSON.stringify(segments)}\n\nBudget allocation already computed (₹ lakh, JSON):\n${JSON.stringify(allocation.rows.map((r) => ({ channel: r.label, lakh: r.lakh, cities: r.cities })))}\n\nWrite the strategy: a short summary, audience segments, one content brief per major channel, and the main risks. Keep to the allocation.`,
      inputSchema: {
        type: "object", required: ["summary", "segments", "briefs", "risks"],
        properties: {
          summary: { type: "string" },
          segments: { type: "array", items: { type: "object", required: ["name", "cities", "insight"], properties: { name: { type: "string" }, cities: { type: "array", items: { type: "string" } }, insight: { type: "string" } } } },
          briefs: { type: "array", items: { type: "object", required: ["channel", "format", "hook", "message"], properties: { channel: { type: "string" }, format: { type: "string" }, hook: { type: "string" }, message: { type: "string" } } } },
          risks: { type: "array", items: { type: "string" } },
        },
      },
    });
    strategy = r.data; model = r.model;
  } catch (e) {
    strategyError = msg(e);
  }

  const plan: AutopilotPlan = { goal: d.goal, objective: d.objective, budgetLakh: d.budgetLakh, cities: d.cities, segments, allocation, shortlist, timeline, strategy, strategyError };
  await db.insert(aiOutputs).values({ userId: user.id, filmId: d.filmId, kind: "autopilot", inputs: { goal: d.goal }, content: plan as unknown as Record<string, unknown>, model });
  revalidatePath(`/films/${d.filmId}/autopilot`);
  return { ok: strategyError ? `Plan ready without the written strategy (${strategyError}).` : "Plan ready for review" };
}

/** Human approval step: nothing is booked or published until the producer approves. */
export async function approveAutopilot(form: FormData) {
  const user = await requireUser();
  const id = z.string().uuid().parse(form.get("planId"));
  const [row] = await db.select().from(aiOutputs).where(and(eq(aiOutputs.id, id), eq(aiOutputs.userId, user.id), eq(aiOutputs.kind, "autopilot")));
  if (!row || row.status === "approved") return;
  const plan = row.content as unknown as AutopilotPlan;
  const rows = plan.allocation.rows.flatMap((r) => r.cities.map((c) => ({
    userId: user.id, filmId: row.filmId, name: `Autopilot · ${CHANNELS[r.channel].label} · ${c.city}`, channel: r.channel, city: c.city,
    plannedLakh: c.lakh, trackingCode: newCode(), status: "approved" as const, source: "autopilot" as const,
  })));
  // Re-approving must not duplicate: skip names already created by an earlier autopilot approval.
  const existing = new Set((await getCampaigns(user.id, row.filmId)).filter((c) => c.source === "autopilot").map((c) => c.name));
  const fresh = rows.filter((r) => !existing.has(r.name));
  if (fresh.length) await db.insert(campaigns).values(fresh);
  await db.update(aiOutputs).set({ status: "approved", approvedAt: new Date() }).where(eq(aiOutputs.id, id));
  revalidatePath(`/films/${row.filmId}`, "layout");
}
