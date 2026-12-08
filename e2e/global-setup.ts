import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { e2eEnv } from "../playwright.config";

/** Start every run from an empty, fully migrated database. */
export default async function globalSetup() {
  const url = e2eEnv.DATABASE_URL;
  if (!/e2e|test/i.test(new URL(url).pathname)) throw new Error(`Refusing to wipe ${url}: the database name must contain "e2e" or "test"`);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  } finally {
    await sql.end();
  }
}
