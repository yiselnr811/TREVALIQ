import { CexError } from './errors';

export type FetchLike = (url: string, init?: any) => Promise<{
  status: number; headers: { get(k: string): string | null }; text(): Promise<string>;
}>;

/** Token bucket sencillo: `ratePerSec` solicitudes/seg con ráfaga `burst`. */
export class RateLimiter {
  private tokens: number;
  private last: number;
  private ratePerSec: number;
  private burst: number;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;
  constructor(ratePerSec: number, burst: number = ratePerSec, now: () => number = () => Date.now(),
              sleep: (ms: number) => Promise<void> = (ms) => new Promise<void>(r => setTimeout(r, ms))) {
    this.ratePerSec = ratePerSec; this.burst = burst; this.now = now; this.sleep = sleep;
    this.tokens = burst; this.last = now();
  }
  async take(): Promise<void> {
    for (;;) {
      const t = this.now();
      this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.ratePerSec);
      this.last = t;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await this.sleep(Math.ceil(((1 - this.tokens) / this.ratePerSec) * 1000));
    }
  }
}

export interface HttpOptions {
  exchange: string;
  baseUrl: string;
  limiter?: RateLimiter;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Cliente HTTP con verbos explícitos para adaptadores CEX. */
export class HttpClient {
  private o: HttpOptions;
  constructor(o: HttpOptions) { this.o = o; }
  get baseUrl() { return this.o.baseUrl; }

  async get(pathAndQuery: string, headers: Record<string, string> = {}): Promise<any> {
    return this.request('GET', pathAndQuery, headers);
  }

  async post(pathAndQuery: string, headers: Record<string, string> = {}, body?: unknown): Promise<any> {
    return this.request('POST', pathAndQuery, headers, body);
  }

  /** Para crear órdenes: no repetir automáticamente una petición cuyo resultado sea incierto. */
  async postOnce(pathAndQuery: string, headers: Record<string, string> = {}, body?: unknown): Promise<any> {
    return this.request('POST', pathAndQuery, headers, body, 0);
  }

  async delete(pathAndQuery: string, headers: Record<string, string> = {}, body?: unknown): Promise<any> {
    return this.request('DELETE', pathAndQuery, headers, body);
  }

  private async request(method: 'GET' | 'POST' | 'DELETE', pathAndQuery: string, headers: Record<string, string> = {}, body?: unknown, retryOverride?: number): Promise<any> {
    const f: FetchLike = this.o.fetchImpl ?? (globalThis.fetch as any);
    const sleep = this.o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
    const max = retryOverride ?? this.o.maxRetries ?? 2;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= max; attempt++) {
      await this.o.limiter?.take();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 10_000);
        let res;
        try {
          res = await f(this.o.baseUrl + pathAndQuery, { method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: ctrl.signal });
        } finally { clearTimeout(timer); }
        const responseText = await res.text();
        if (res.status === 429 || res.status === 418) {
          const ra = Number(res.headers.get('retry-after')) * 1000 || 1000 * 2 ** attempt;
          if (attempt < max) { await sleep(ra); continue; }
          throw new CexError('RATE_LIMIT', this.o.exchange, 'Límite de frecuencia alcanzado', ra);
        }
        if (res.status === 451 || (res.status === 403 && /cloudfront|region|country|restricted/i.test(responseText)))
          throw new CexError('REGION', this.o.exchange, 'Servicio no disponible desde la región del backend');
        if (res.status >= 500) {
          lastErr = new CexError('EXCHANGE', this.o.exchange, `Error del exchange (${res.status})`);
          if (attempt < max) { await sleep(500 * 2 ** attempt); continue; }
          throw lastErr;
        }
        let json: any;
        try { json = responseText ? JSON.parse(responseText) : {}; } catch {
          throw new CexError('EXCHANGE', this.o.exchange, `Respuesta no válida (${res.status})`);
        }
        return { status: res.status, json };
      } catch (e) {
        if (e instanceof CexError) throw e;
        lastErr = e;
        if (attempt < max) { await sleep(500 * 2 ** attempt); continue; }
        throw new CexError('NETWORK', this.o.exchange, 'No se pudo contactar al exchange');
      }
    }
    throw lastErr;
  }
}

export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
};
