import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { seal } from "@/lib/crypto";
import { getProfile } from "@/lib/sources/instagram";
import { syncInstagram } from "@/lib/pipeline/social";

const { socialAccounts, socialSnapshots } = schema;

/** Verify a token by reading the profile, store it encrypted, and pull the first numbers. */
export async function saveInstagramAccount(userId: string, filmId: number, token: string, expiresAt: Date | null) {
  const profile = await getProfile(token);
  const values = { userId, filmId, platform: "instagram" as const, externalId: profile.id, username: profile.username, tokenSealed: seal(token), tokenExpiresAt: expiresAt, lastError: null };
  const [acct] = await db.insert(socialAccounts).values(values)
    .onConflictDoUpdate({ target: [socialAccounts.userId, socialAccounts.filmId, socialAccounts.platform], set: values })
    .returning({ id: socialAccounts.id });
  const sync = await syncInstagram(acct.id);
  return { username: profile.username, sync };
}

/** This producer's Instagram connection for a film, with its snapshots (oldest first). */
export async function getInstagram(userId: string, filmId: number) {
  const [acct] = await db.select({
    id: socialAccounts.id, username: socialAccounts.username, tokenExpiresAt: socialAccounts.tokenExpiresAt,
    lastSyncedAt: socialAccounts.lastSyncedAt, lastError: socialAccounts.lastError, createdAt: socialAccounts.createdAt,
  }).from(socialAccounts)
    .where(and(eq(socialAccounts.userId, userId), eq(socialAccounts.filmId, filmId), eq(socialAccounts.platform, "instagram")));
  if (!acct) return null;
  const snaps = (await db.select().from(socialSnapshots).where(eq(socialSnapshots.accountId, acct.id)).orderBy(desc(socialSnapshots.day)).limit(30)).reverse();
  return { account: acct, latest: snaps.at(-1) ?? null, history: snaps };
}
