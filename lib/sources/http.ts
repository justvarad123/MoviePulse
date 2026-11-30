export class SourceError extends Error {
  constructor(public source: string, public status: number, message: string, public body?: unknown) {
    super(`${source}: ${message}`);
  }
}

type Opts = { source: string; headers?: Record<string, string>; timeoutMs?: number; retries?: number };

/** GET JSON with a timeout, and retries with backoff on 429 and 5xx. */
export async function getJson<T>(url: string, { source, headers, timeoutMs = 15_000, retries = 2 }: Opts): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      if (res.ok) return (await res.json()) as T;
      const body = await res.json().catch(() => undefined);
      const err = new SourceError(source, res.status, `HTTP ${res.status}`, body);
      if (res.status !== 429 && res.status < 500) throw err;
      lastErr = err;
    } catch (e) {
      if (e instanceof SourceError && e.status !== 429 && e.status < 500) throw e;
      lastErr = e;
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
  }
  throw lastErr instanceof Error ? lastErr : new SourceError(source, 0, String(lastErr));
}
