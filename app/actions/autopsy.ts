"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { runAutopsy, savedAutopsy, setCauseFeedback } from "@/lib/autopsyData";
import { CAUSES, type CauseKey } from "@/lib/analytics/autopsy";

export type ActionState = { ok?: string; error?: string } | undefined;

const Id = z.coerce.number().int().positive();
const Key = z.enum(Object.keys(CAUSES) as [CauseKey, ...CauseKey[]]);

/** Recompute and save this film's autopsy (also done daily after the data refresh). */
export async function recomputeAutopsy(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = Id.safeParse(form.get("filmId"));
  if (!p.success) return { error: "Film not found" };
  const a = await runAutopsy(user.id, p.data);
  revalidatePath(`/films/${p.data}/autopsy`);
  return a ? { ok: `Updated: ${a.verdict.label}, ${a.verdict.recoveryPct}% of the investment recovered.` } : { error: "Needs a release date in the past, a budget and at least one day of box office." };
}

/**
 * The producer says whether a cause was real. Each answer is training data for the cause
 * weights: the autopsy is saved first if it hasn't been yet, so feedback is never lost.
 */
export async function causeFeedback(form: FormData) {
  const user = await requireUser();
  const p = z.object({ filmId: Id, key: Key, verdict: z.enum(["confirmed", "rejected", "clear"]) })
    .safeParse({ filmId: form.get("filmId"), key: form.get("key"), verdict: form.get("verdict") });
  if (!p.success) return;
  if (!(await savedAutopsy(user.id, p.data.filmId))) await runAutopsy(user.id, p.data.filmId);
  await setCauseFeedback(user.id, p.data.filmId, p.data.key, p.data.verdict === "clear" ? null : p.data.verdict);
  revalidatePath(`/films/${p.data.filmId}/autopsy`);
}
