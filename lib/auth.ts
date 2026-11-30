import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";

const COOKIE = "mp_session";
const SESSION_DAYS = 30;
const { users, sessions, authAttempts } = schema;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt,
  });
  // Opportunistic cleanup of expired sessions.
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, sha256(token)));
  jar.delete(COOKIE);
}

/** The signed-in user for this request, or null. Cached per request. */
export const getCurrentUser = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name, role: users.role })
    .from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())));
  return row ?? null;
});

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/dashboard");
  return u;
}

// ---- Rate limiting -----------------------------------------------------------------

const WINDOW_MIN = 15;
const MAX_FAILS_PER_EMAIL = 8;
const MAX_ATTEMPTS_PER_IP = 40;

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function isRateLimited(email: string, ip: string) {
  const since = new Date(Date.now() - WINDOW_MIN * 60_000);
  const [row] = await db.select({
    emailFails: sql<number>`count(*) filter (where ${authAttempts.key} = ${"email:" + email} and not ${authAttempts.succeeded})`,
    ipAll: sql<number>`count(*) filter (where ${authAttempts.key} = ${"ip:" + ip})`,
  }).from(authAttempts).where(gt(authAttempts.at, since));
  return Number(row.emailFails) >= MAX_FAILS_PER_EMAIL || Number(row.ipAll) >= MAX_ATTEMPTS_PER_IP;
}

export async function recordAttempt(email: string, ip: string, succeeded: boolean) {
  await db.insert(authAttempts).values([
    { key: "email:" + email, succeeded },
    { key: "ip:" + ip, succeeded },
  ]);
  await db.delete(authAttempts).where(lt(authAttempts.at, new Date(Date.now() - 86_400_000)));
}
