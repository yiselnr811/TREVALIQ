import { RateLimiter } from './limiter.ts';
import type { FetchLike } from './rpc.ts';
import { getChainConfig } from './chains.ts';
import type { AssetRef, NormPrice } from './types.ts';

/** id DefiLlama de un activo; vacío en testnet (sin valor de mercado). */
export function priceId(a: AssetRef, network: 'mainnet' | 'testnet' = 'mainnet'): string {
  if (network === 'testnet') return '';
  const c = getChainConfig(a.chain, 'mainnet');
  if (a.kind === 'native') return c.nativePriceId;
  return a.address ? `${c.llamaChain}:${c.kind === 'evm' ? a.address.toLowerCase() : a.address}` : '';
}

/** Precios vía DefiLlama (gratuito, sin clave). Caché en memoria 60 s; lotes de 50 ids. */
export class PriceService {
  private cache = new Map<string, NormPrice & { exp: number }>();
  private f: FetchLike; private ttl: number; private now: () => number; private limiter: RateLimiter;
  constructor(o: { fetchImpl?: FetchLike; ttlMs?: number; now?: () => number; base?: string } = {}) {
    this.f = o.fetchImpl ?? (globalThis.fetch as any); this.ttl = o.ttlMs ?? 60_000; this.now = o.now ?? Date.now;
    this.limiter = new RateLimiter(2, 2); this.base = o.base ?? 'https://coins.llama.fi';
  }
  private base: string;

  async getPrices(ids: string[]): Promise<Map<string, NormPrice>> {
    const out = new Map<string, NormPrice>(); const t = this.now();
    const need = [...new Set(ids.filter(Boolean))].filter(id => {
      const c = this.cache.get(id); if (c && c.exp > t) { out.set(id, c); return false; } return true; });
    for (let i = 0; i < need.length; i += 50) {
      const part = need.slice(i, i + 50);
      try {
        await this.limiter.take();
        const res = await this.f(`${this.base}/prices/current/${part.join(',')}`, { method: 'GET' });
        if (res.status !== 200) continue; // sin precio: el motor trabaja con valor desconocido
        const j = JSON.parse(await res.text());
        for (const [rawId, v] of Object.entries<any>(j.coins ?? {})) {
          let id = rawId;
          if (typeof v.price !== 'number') continue;
          id = part.find(x => x.toLowerCase() === id.toLowerCase()) ?? id; // DefiLlama puede variar mayúsculas
          const p: NormPrice = { id, usd: v.price, symbol: v.symbol, ts: (v.timestamp ?? 0) * 1000, confidence: v.confidence };
          this.cache.set(id, { ...p, exp: t + this.ttl }); out.set(id, p);
        }
      } catch { /* precios opcionales: no bloquean la supervisión */ }
    }
    return out;
  }
}
