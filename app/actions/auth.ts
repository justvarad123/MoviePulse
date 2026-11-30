"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { env, adminEmails } from "@/lib/env";
import {
  createSession, destroySession, hashPassword, verifyPassword, isRateLimited, recordAttempt, clientIp,
} from "@/lib/auth";

export type FormState = { error?: string; fields?: Record<string, string> } | undefined;

const Email = z.string().trim().toLowerCase().email("Enter a valid email address").max(200);

const SignUp = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: Email,
  password: z.string().min(10, "Use at least 10 characters").max(200),
});

// Compare against a real hash when the email doesn't exist, so timing doesn't reveal accounts.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const raw = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  if (env.SIGNUP_OPEN !== "true" && !adminEmails.has(raw.email.trim().toLowerCase())) {
    return { error: "Sign-ups are closed. Ask an admin for access.", fields: raw };
  }
  const parsed = SignUp.safeParse({ ...raw, password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields: raw };
  const { name, email, password } = parsed.data;

  const ip = await clientIp();
  if (await isRateLimited(email, ip)) return { error: "Too many attempts. Try again in 15 minutes.", fields: raw };

  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (exists) {
    await recordAttempt(email, ip, false);
    return { error: "An account with this email already exists. Sign in instead.", fields: raw };
  }
  const [user] = await db.insert(schema.users).values({
    name, email, passwordHash: await hashPassword(password), role: adminEmails.has(email) ? "admin" : "producer",
  }).returning({ id: schema.users.id });
  await recordAttempt(email, ip, true);
  await createSession(user.id);
  redirect("/dashboard");
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const emailRaw = String(form.get("email") ?? "");
  const parsed = z.object({ email: Email, password: z.string().min(1, "Enter your password").max(200) })
    .safeParse({ email: emailRaw, password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields: { email: emailRaw } };
  const { email, password } = parsed.data;

  const ip = await clientIp();
  if (await isRateLimited(email, ip)) return { error: "Too many attempts. Try again in 15 minutes.", fields: { email } };

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
  await recordAttempt(email, ip, Boolean(user && ok));
  if (!user || !ok) return { error: "Email or password is incorrect.", fields: { email } };

  // Promote if the email was added to ADMIN_EMAILS after sign-up.
  if (adminEmails.has(email) && user.role !== "admin") {
    await db.update(schema.users).set({ role: "admin" }).where(eq(schema.users.id, user.id));
  }
  await createSession(user.id);
  const next = String(form.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
}

export async function signOut() {
  await destroySession();
  redirect("/");
}
