"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { rollbackTo, trainAll } from "@/lib/training";

export type ActionState = { ok?: string; error?: string } | undefined;

/** Admins retrain everything; a producer retrains only their own models. */
export async function trainNow(_: ActionState): Promise<ActionState> {
  const user = await requireUser();
  const r = await trainAll(user.role === "admin" ? {} : { onlyUserId: user.id });
  revalidatePath("/learning");
  const trained = r.filter((x) => !x.skipped);
  const promoted = trained.filter((x) => x.promoted).length;
  if (!trained.length) return { ok: "Nothing new to learn from since the last training." };
  return { ok: `Trained ${trained.length} model${trained.length === 1 ? "" : "s"}; ${promoted} improved enough to go live.` };
}

export async function rollback(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = z.coerce.number().int().positive().safeParse(form.get("id"));
  if (!id.success) return { error: "Pick a version" };
  const ok = await rollbackTo(id.data, user);
  revalidatePath("/learning");
  return ok ? { ok: "That version is live again." } : { error: "You can't restore that version." };
}

export async function setSharing(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const on = form.get("share") === "on";
  await db.update(schema.users).set({ shareLearning: on }).where(eq(schema.users.id, user.id));
  revalidatePath("/learning");
  return { ok: on ? "Your results will help train the shared models." : "Your results are no longer used for the shared models. Your own models still learn." };
}
