// Applies SQL migrations in ./drizzle. Run with `npm run db:migrate` (also runs on Vercel builds).
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
migrate(drizzle(client), { migrationsFolder: "./drizzle" })
  .then(() => console.log("Migrations applied"))
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => client.end());
