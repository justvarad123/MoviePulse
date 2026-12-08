import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { open, seal } from "@/lib/crypto";
import { getProfile, getWeekTotals, getAudienceCities, getRecentPosts, refreshToken } from "@/lib/sources/instagram";
import { SourceError } from "@/lib/sources/http";
import { istDay } from "@/lib/time";

const { socialAccounts, socialSnapshots } = schema;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// Long-lived tokens last about 60 days. Extend them once they're within 10 days of expiry.
const REFRESH_WITHIN_MS = 10 * 86_400_000;

/** Pull today's numbers for one connected Instagram account. Never throws. */
export async function syncInstagram(accountId: number): Promise<{ ok: boolean; error?: string }> {
  const [acct] = await db.select().from(socialAccounts).where(eq(socialAccounts.id, accountId));
  if (!acct) return { ok: false, error: "Account not found" };
  try {
    let token = open(acct.tokenSealed);
    if (acct.tokenExpiresAt && acct.tokenExpiresAt.getTime() - Date.now() < REFRESH_WITHIN_MS) {
      const r = await refreshToken(token);
      token = r.token;
      await db.update(socialAccounts).set({ tokenSealed: seal(token), tokenExpiresAt: r.expiresAt }).where(eq(socialAccounts.id, acct.id));
    }
    const profile = await getProfile(token);
    const [week, audience, posts] = await Promise.all([
      getWeekTotals(profile.id, token),
      getAudienceCities(profile.id, token),
      getRecentPosts(profile.id, token),
    ]);
    const row = {
      followers: profile.followers, reach7d: week.reach, views7d: week.views, interactions7d: week.interactions, engaged7d: week.engaged,
      cityBasis: audience.basis, cities: audience.cities, posts,
    };
    await db.insert(socialSnapshots).values({ accountId: acct.id, day: istDay(), ...row })
      .onConflictDoUpdate({ target: [socialSnapshots.accountId, socialSnapshots.day], set: row });
    await db.update(socialAccounts).set({ username: profile.username, lastSyncedAt: new Date(), lastError: null }).where(eq(socialAccounts.id, acct.id));
    return { ok: true };
  } catch (e) {
    const expired = e instanceof SourceError && (e.status === 401 || JSON.stringify(e.body ?? "").includes("OAuthException"));
    const error = expired ? "Instagram access has expired or was revoked. Reconnect the account." : errText(e);
    await db.update(socialAccounts).set({ lastSyncedAt: new Date(), lastError: error }).where(eq(socialAccounts.id, acct.id));
    return { ok: false, error };
  }
}

/** Sync every connected account, least recently synced first, until the deadline. */
export async function syncAllInstagram({ deadline }: { deadline: number }) {
  const due = await db.select({ id: socialAccounts.id }).from(socialAccounts)
    .orderBy(sql`${socialAccounts.lastSyncedAt} asc nulls first`, asc(socialAccounts.id));
  let synced = 0, failed = 0;
  for (const a of due) {
    if (Date.now() > deadline) break;
    const r = await syncInstagram(a.id);
    if (r.ok) synced++; else failed++;
  }
  return { synced, failed, remaining: due.length - synced - failed };
}
