"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth";
import { normalizeCity } from "@/lib/analytics/markets";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";

const LANG_BY_NAME = Object.fromEntries(Object.entries(LANGUAGE_NAMES).map(([code, name]) => [name.toLowerCase(), code]));
const toLang = (l: string) => { const k = l.toLowerCase(); return LANG_BY_NAME[k] ?? (k in LANGUAGE_NAMES ? k : k.slice(0, 2)); };

export type ActionState = { ok?: string; error?: string } | undefined;
const { partners } = schema;

const list = (v: FormDataEntryValue | null) => String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
const optNum = (v: FormDataEntryValue | null) => (v == null || String(v).trim() === "" ? undefined : v);

const PartnerInput = z.object({
  kind: z.enum(["creator", "agency", "brand"]),
  name: z.string().trim().min(2, "Add a name").max(120),
  url: z.string().trim().max(300).refine((u) => /^https?:\/\//.test(u), "Use a full https:// link").optional(),
  followers: z.coerce.number().int().min(0).max(1e10).optional(),
  avgViews: z.coerce.number().int().min(0).max(1e10).optional(),
  avgLikes: z.coerce.number().int().min(0).max(1e10).optional(),
  avgComments: z.coerce.number().int().min(0).max(1e10).optional(),
  costLakhMin: z.coerce.number().min(0).max(10000).optional(),
  costLakhMax: z.coerce.number().min(0).max(10000).optional(),
  contact: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function addPartner(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  const g = (k: string) => form.get(k);
  const p = PartnerInput.safeParse({
    kind: g("kind"), name: g("name"), url: String(g("url") ?? "").trim() || undefined,
    followers: optNum(g("followers")), avgViews: optNum(g("avgViews")), avgLikes: optNum(g("avgLikes")), avgComments: optNum(g("avgComments")),
    costLakhMin: optNum(g("costLakhMin")), costLakhMax: optNum(g("costLakhMax")),
    contact: String(g("contact") ?? "").trim() || undefined, notes: String(g("notes") ?? "").trim() || undefined,
  });
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  if (d.costLakhMin != null && d.costLakhMax != null && d.costLakhMax < d.costLakhMin) return { error: "Maximum cost is below the minimum" };
  await db.insert(partners).values({
    ...d,
    cities: list(g("cities")).map(normalizeCity),
    languages: list(g("languages")).map(toLang),
    categories: list(g("categories")).map((c) => c.toLowerCase()),
    audienceTags: list(g("audienceTags")).map((c) => c.toLowerCase()),
    createdBy: user.id,
    verified: false,
  });
  revalidatePath("/partners");
  return { ok: `Added ${d.name}` };
}

export async function verifyPartner(form: FormData) {
  await requireAdmin();
  await db.update(partners).set({ verified: form.get("on") === "1" }).where(eq(partners.id, z.coerce.number().int().parse(form.get("id"))));
  revalidatePath("/partners");
}

/** Whoever added a partner, or an admin, can remove it. */
export async function deletePartner(form: FormData) {
  const user = await requireUser();
  const id = z.coerce.number().int().parse(form.get("id"));
  const cond = user.role === "admin" ? eq(partners.id, id) : and(eq(partners.id, id), eq(partners.createdBy, user.id));
  await db.delete(partners).where(cond);
  revalidatePath("/partners");
}
