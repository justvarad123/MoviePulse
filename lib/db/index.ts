import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { env } from "@/lib/env";

// Reuse one pool across hot reloads in dev and across invocations of a warm serverless instance.
const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

const client =
  globalForDb.pg ??
  postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === "production" ? 5 : 10,
    onnotice: () => {},
    prepare: false, // required for Neon's pooled (pgbouncer) connection string
    ssl: env.DATABASE_URL.includes("sslmode=require") ? "require" : undefined,
  });
if (env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
export { schema };
