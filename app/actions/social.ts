"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEncrypt } from "@/lib/crypto";
import { saveInstagramAccount } from "@/lib/socialAccounts";
import { syncInstagram } from "@/lib/pipeline/social";
import { SourceError } from "@/lib/sources/http";

export type ActionState = { ok?: string; error?: string } | undefined;

const { socialAccounts, films } = schema;
const Id = z.coerce.number().int().positive();
const touch = (filmId: number) => { revalidatePath(`/films/${filmId}/social`); revalidatePath(`/films/${filmId}/markets`); };

/** Connect with a long-lived token pasted from Meta's dashboard (when no Instagram app is set up). */
export async function connectInstagramToken(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const p = z.object({
    filmId: Id,
    token: z.string().trim().min(20, "Paste the full access token").max(1000, "That doesn't look like an access token").regex(/^[A-Za-z0-9._|-]+$/, "That doesn't look like an access token"),
  }).safeParse({ filmId: form.get("filmId"), token: form.get("token") });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form" };
  if (!canEncrypt()) return { error: "Connections need TOKEN_ENCRYPTION_KEY set on the server." };
  const [film] = await db.select({ id: films.id }).from(films).where(eq(films.id, p.data.filmId));
  if (!film) return { error: "Film not found" };
  try {
    // Pasted long-lived tokens last about 60 days; the daily sync extends them before then.
    const r = await saveInstagramAccount(user.id, p.data.filmId, p.data.token, new Date(Date.now() + 59 * 86_400_000));
    touch(p.data.filmId);
    return r.sync.ok ? { ok: `Connected @${r.username}` } : { ok: `Connected @${r.username}. First sync: ${r.sync.error}` };
  } catch (e) {
    return { error: e instanceof SourceError && (e.status === 400 || e.status === 401) ? "Instagram rejected that token. Check it's a valid Instagram user token with insights access." : "Couldn't reach Instagram. Try again." };
  }
}

async function ownAccount(userId: string, form: FormData) {
  const id = Id.safeParse(form.get("accountId"));
  if (!id.success) return null;
  const [a] = await db.select({ id: socialAccounts.id, filmId: socialAccounts.filmId }).from(socialAccounts)
    .where(and(eq(socialAccounts.id, id.data), eq(socialAccounts.userId, userId)));
  return a ?? null;
}

export async function syncInstagramNow(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const a = await ownAccount(user.id, form);
  if (!a) return { error: "Account not found" };
  const r = await syncInstagram(a.id);
  touch(a.filmId);
  return r.ok ? { ok: "Synced" } : { error: r.error };
}

export async function disconnectInstagram(form: FormData) {
  const user = await requireUser();
  const a = await ownAccount(user.id, form);
  if (!a) return;
  await db.delete(socialAccounts).where(eq(socialAccounts.id, a.id));
  touch(a.filmId);
}
