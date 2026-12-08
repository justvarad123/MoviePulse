"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { newCode } from "@/lib/codes";
import { CityBrief, pullInputs } from "@/lib/pullData";
import { buildPlan, DIAGNOSES, PLAYBOOK, scoreTactics } from "@/lib/analytics/pull";
import { askClaudeTool } from "@/lib/sources/claude";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { getCampaigns } from "@/lib/workspace";

export type ActionState = { ok?: string; error?: string } | undefined;

const { campaigns, aiOutputs } = schema;
const Id = z.coerce.number().int().positive();
const Budget = z.coerce.number().min(1, "Set a budget of at least ₹1 lakh").max(5000, "That budget looks too large");

/** Turn the recommended plan into draft campaigns with tracking links, ready for approval. */
export async function addPlanToCampaigns(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ filmId: Id, budgetLakh: Budget }).safeParse({ filmId: form.get("filmId"), budgetLakh: form.get("budgetLakh") });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  const inputs = await pullInputs(user.id, p.data.filmId);
  if (!inputs) return { error: "Film not found" };
  // Recomputed on the server from the same data the page showed: the client sends no amounts.
  const plan = buildPlan({ budgetLakh: p.data.budgetLakh, cities: inputs.diagnosed, film: inputs.context, learned: inputs.learned });
  if (!plan.lines.length) return { error: "There's nothing to add for this budget." };

  const existing = new Set((await getCampaigns(user.id, p.data.filmId)).filter((c) => c.source === "playbook").map((c) => c.name));
  const rows = plan.lines
    .filter((l) => l.channel !== "distribution")
    .map((l) => {
      const t = PLAYBOOK.find((x) => x.id === l.tacticId)!;
      return {
        userId: user.id, filmId: p.data.filmId, name: `${l.tactic} · ${l.city}`, channel: l.channel, city: l.city, plannedLakh: l.lakh,
        startDay: l.start, endDay: l.end, trackingCode: newCode(), status: "draft" as const, source: "playbook" as const,
        notes: `${DIAGNOSES[l.diagnosis].label}. ${t.how} Watch: ${l.kpi}. ${l.stopRule}`.slice(0, 1000),
      };
    })
    .filter((r) => !existing.has(r.name));
  if (!rows.length) return { ok: "These campaigns are already in your list." };
  await db.insert(campaigns).values(rows);
  revalidatePath(`/films/${p.data.filmId}/campaigns`);
  revalidatePath(`/films/${p.data.filmId}/playbook`);
  return { ok: `Added ${rows.length} draft ${rows.length === 1 ? "campaign" : "campaigns"} with tracking links. Approve them in Campaigns.` };
}



/** A creative brief for one city, grounded in that city's diagnosis and best tactics. */
export async function generateCityBrief(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({ filmId: Id, city: z.string().trim().min(2).max(60) }).safeParse({ filmId: form.get("filmId"), city: form.get("city") });
  if (!p.success) return { error: "Pick a city" };
  const inputs = await pullInputs(user.id, p.data.filmId);
  if (!inputs) return { error: "Film not found" };
  const c = inputs.diagnosed.find((d) => d.city === p.data.city);
  if (!c) return { error: "City not found" };
  const tactics = scoreTactics(c, inputs.context, inputs.learned).slice(0, 4).map((s) => ({ name: s.tactic.name, how: s.tactic.how }));
  const f = inputs.fm.film;
  try {
    const { data, model } = await askClaudeTool({
      system: "You are a film marketing strategist for Indian theatrical releases. Write for one specific city. Use only the data provided. Hooks must be short, natural lines a local audience would actually say, in the languages people there use for films. No invented facts about the film.",
      user: `Film: ${JSON.stringify({ title: f.title, language: LANGUAGE_NAMES[f.language] ?? f.language, genres: f.genres, releaseDate: f.releaseDate, overview: f.overview, trailerMoments: (inputs.fm.reaction?.moments ?? []).map((m) => m.label).slice(0, 3) })}\n\nCity: ${c.city}\nDiagnosis: ${DIAGNOSES[c.diagnosis].label}: ${DIAGNOSES[c.diagnosis].meaning}\nEvidence: ${c.evidence.join("; ")}\nRecommended tactics: ${JSON.stringify(tactics)}\n\nWrite the creative angle for this city, 2–4 hook lines (with language and where to use each), a brief for local creators, one offer idea, and what to avoid.`,
      toolName: "save_city_brief",
      description: "Save the city creative brief.",
      inputSchema: {
        type: "object", required: ["angle", "hooks", "creatorBrief", "offer", "avoid"],
        properties: {
          angle: { type: "string" },
          hooks: { type: "array", items: { type: "object", required: ["line", "language", "where"], properties: { line: { type: "string" }, language: { type: "string" }, where: { type: "string" } } } },
          creatorBrief: { type: "string" }, offer: { type: "string" }, avoid: { type: "array", items: { type: "string" } },
        },
      },
      parse: CityBrief,
      maxTokens: 1200,
    });
    await db.insert(aiOutputs).values({ userId: user.id, filmId: p.data.filmId, kind: "city_brief", inputs: { city: c.city, diagnosis: c.diagnosis }, content: data as unknown as Record<string, unknown>, model });
  } catch (e) {
    return { error: `Couldn't write the brief: ${e instanceof Error ? e.message : "try again"}` };
  }
  revalidatePath(`/films/${p.data.filmId}/playbook`);
  return { ok: `Brief ready for ${c.city}` };
}

