import { env } from "@/lib/env";
import { SourceError } from "./http";

// Monid (https://monid.ai): one API key in front of many data providers. MoviePulse only calls
// Monid's free "Simple Free Tools" (provider `sft`) for public Reddit posts and comments, and
// every run is sent with maxCost 0, so Monid refuses anything that would cost money.
//
// Optional and off by default (MONID_ENABLED). Monid doesn't say how it collects social data,
// so it's labelled beta in the app and kept out of the Pulse score.

const PROVIDER = "sft";
export const REDDIT_SEARCH = "/free/reddit/search";
export const REDDIT_COMMENTS = "/free/reddit/comments";

export const monidEnabled = () => env.MONID_ENABLED === "true" && !!env.MONID_API_KEY;

/** Monid's free tier is out for today (or the workspace hit a spend control). Stop calling. */
export class MonidLimitError extends Error {}

type RunStatus = "READY" | "RUNNING" | "STOPPING" | "COMPLETED" | "FAILED" | "BLOCKED" | "STOPPED" | "TIMED_OUT";
type Run = { runId: string; status: RunStatus; output?: unknown; providerResponse?: { httpStatus?: number }; reason?: string };

const FINAL: RunStatus[] = ["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"];

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; json: unknown; retryAfter: string | null }> {
  const res = await fetch(`${env.MONID_BASE_URL}${path}`, {
    method,
    headers: { authorization: `Bearer ${env.MONID_API_KEY}`, "content-type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, retryAfter: res.headers.get("retry-after") };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errCode = (j: unknown) => (j && typeof j === "object" && "errorCode" in j ? String((j as { errorCode: unknown }).errorCode) : "");

/**
 * Run a free endpoint and return its output, or null when the target has no data (Monid
 * answers 404 for "no match" and "post has no comments"). Asynchronous runs are polled.
 */
export async function runFree(endpoint: string, body: Record<string, unknown>, { pollMs = 1500, maxWaitMs = 25_000 } = {}): Promise<unknown | null> {
  const r = await call("POST", "/v1/run", { provider: PROVIDER, endpoint, input: { body }, maxCost: 0 });
  if (r.status === 429 || r.status === 402 || errCode(r.json) === "MAX_COST_EXCEEDED") {
    throw new MonidLimitError(r.status === 429 ? `Monid free-tier limit reached${r.retryAfter ? ` (retry in ${r.retryAfter}s)` : ""}` : "Monid refused a paid run");
  }
  if (r.status === 404) return null;
  if (r.status === 401 || r.status === 403) throw new SourceError("Monid", r.status, "Monid rejected the API key", r.json);
  if (r.status >= 400 && r.status !== 408) throw new SourceError("Monid", r.status, `HTTP ${r.status}`, r.json);

  let run = r.json as Run;
  const started = Date.now();
  while (!FINAL.includes(run.status)) {
    if (Date.now() - started > maxWaitMs) throw new SourceError("Monid", 408, "Monid run took too long");
    await sleep(pollMs);
    const p = await call("GET", `/v1/runs/${encodeURIComponent(run.runId)}`);
    if (p.status >= 400) throw new SourceError("Monid", p.status, `HTTP ${p.status}`, p.json);
    run = p.json as Run;
  }
  if (run.status === "BLOCKED") throw new MonidLimitError(`Monid blocked the run${run.reason ? `: ${run.reason}` : ""}`);
  if (run.status !== "COMPLETED") throw new SourceError("Monid", 0, `Monid run ${run.status.toLowerCase()}`);
  const http = run.providerResponse?.httpStatus ?? 200;
  if (http === 404) return null;
  if (http === 429) throw new MonidLimitError("Monid free-tier limit reached");
  if (http >= 400) throw new SourceError("Monid", http, `Provider HTTP ${http}`, run.output);
  return run.output ?? null;
}

// ---- Input field discovery -----------------------------------------------------------------
// Monid publishes each endpoint's input as a JSON Schema via the (free) inspect call. Reading it
// means we never hard-code a field name that Monid might rename.

type BodySchema = { properties?: Record<string, { type?: string; description?: string }>; required?: string[] };
const fieldCache = new Map<string, string>();

/** Pick the body field for a value: prefer known names, then the first required string field. */
export function pickField(schema: BodySchema | undefined, preferred: string[]): string | null {
  const props = schema?.properties ?? {};
  const names = Object.keys(props);
  for (const p of preferred) {
    const hit = names.find((n) => n.toLowerCase() === p.toLowerCase());
    if (hit) return hit;
  }
  const req = (schema?.required ?? []).filter((n) => !props[n]?.type || props[n].type === "string");
  return req[0] ?? names.find((n) => props[n]?.type === "string") ?? null;
}

export async function inputField(endpoint: string, preferred: string[]): Promise<string> {
  const cached = fieldCache.get(endpoint);
  if (cached) return cached;
  const r = await call("POST", "/v1/inspect", { provider: PROVIDER, endpoint });
  if (r.status === 401 || r.status === 403) throw new SourceError("Monid", r.status, "Monid rejected the API key", r.json);
  if (r.status >= 400) throw new SourceError("Monid", r.status, `HTTP ${r.status}`, r.json);
  const schema = (r.json as { input?: { body?: BodySchema } })?.input?.body;
  const field = pickField(schema, preferred);
  if (!field) throw new SourceError("Monid", 0, `Couldn't find the input field for ${endpoint}`);
  fieldCache.set(endpoint, field);
  return field;
}

export const _resetMonidCache = () => fieldCache.clear();
