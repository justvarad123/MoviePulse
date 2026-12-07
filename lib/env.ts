import { z } from "zod";

// Data-source keys are optional: each feature reports clearly when its key is missing
// instead of the whole app refusing to start.
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  ADMIN_EMAILS: z.string().default(""),
  SIGNUP_OPEN: z.enum(["true", "false"]).default("true"),
  CRON_SECRET: z.string().optional(),

  TMDB_API_KEY: z.string().optional(), // v4 "API Read Access Token" or v3 key
  YOUTUBE_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-5-5"),
  ANTHROPIC_BASE_URL: z.string().url().optional(),
  TRENDS_ENABLED: z.enum(["true", "false"]).default("true"),

  // Overridable so local development and tests can point at mock servers.
  TMDB_BASE_URL: z.string().url().default("https://api.themoviedb.org/3"),
  YOUTUBE_BASE_URL: z.string().url().default("https://www.googleapis.com/youtube/v3"),

  // Tracked links (/go/<code>) only redirect to these hosts when set, e.g.
  // "in.bookmyshow.com,www.district.in,paytm.com". Recommended when sign-up is open.
  LINK_ALLOWED_HOSTS: z.string().default(""),

  COMMENTS_PER_FILM: z.coerce.number().int().min(0).max(1000).default(300),
  DISCOVER_DAYS_AHEAD: z.coerce.number().int().min(7).max(365).default(90),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new Error(`Invalid environment: ${issues}`);
}
export const env = parsed.data;

export const adminEmails = new Set(
  env.ADMIN_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
);

export const linkAllowedHosts = env.LINK_ALLOWED_HOSTS.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);

/** True when a campaign destination is allowed by LINK_ALLOWED_HOSTS (or no list is set). */
export function destinationAllowed(url: string) {
  if (!linkAllowedHosts.length) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return linkAllowedHosts.some((h) => host === h || host.endsWith("." + h));
  } catch { return false; }
}
