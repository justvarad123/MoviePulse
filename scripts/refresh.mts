// Run the daily refresh from the command line: `npm run refresh` (loads .env.local).
import nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd());

const { refreshAll } = await import("@/lib/pipeline/refresh");
const result = await refreshAll({ budgetMs: 10 * 60_000 });
console.log(JSON.stringify(result, null, 2));
process.exit(0);
