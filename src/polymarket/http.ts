export class PolymarketApiError extends Error {
  constructor(
    public kind: "http" | "timeout" | "network",
    public status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "PolymarketApiError";
  }
}

interface Opts {
  timeoutMs?: number;
  retries?: number;
}

async function attempt<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new PolymarketApiError("http", res.status, `HTTP ${res.status} for ${url}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof PolymarketApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new PolymarketApiError("timeout", null, `Timeout after ${timeoutMs}ms for ${url}`);
    }
    throw new PolymarketApiError("network", null, `Network error for ${url}: ${String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function isRetryable(err: PolymarketApiError): boolean {
  return err.kind === "timeout" || err.kind === "network" || (err.status ?? 0) >= 500;
}

/** GET `url` and parse JSON. Retries `retries` times (default 1) on 5xx/timeout/network. */
export async function getJson<T>(url: string, opts: Opts = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const retries = opts.retries ?? 1;
  let lastErr: PolymarketApiError | undefined;
  for (let i = 0; i <= retries; i++) {
    try {
      return await attempt<T>(url, timeoutMs);
    } catch (err) {
      if (!(err instanceof PolymarketApiError)) throw err;
      lastErr = err;
      if (!isRetryable(lastErr)) throw lastErr;
    }
  }
  throw lastErr ?? new PolymarketApiError("network", null, `Request never attempted for ${url}`);
}
