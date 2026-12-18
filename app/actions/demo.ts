"use server";

import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { DEMO_EMAIL, demoEnabled } from "@/lib/demo";

/** Sign in as the seeded demo producer. Only exists on a demo deployment. */
export async function demoSignIn() {
  if (!demoEnabled()) notFound();
  const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, DEMO_EMAIL));
  if (!u) throw new Error("Run scripts/seed-demo.mts first");
  await createSession(u.id);
  redirect("/demo");
}
