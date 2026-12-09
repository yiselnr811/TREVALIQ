import { DexError } from './errors.ts';
import { RateLimiter } from './limiter.ts';

export type FetchLike = (url: string, init?: any) => Promise<{ status: number; text(): Promise<string> }>;

/** Métodos de SOLO LECTURA. Cualquier otro (envío, firma, simulación, faucet) se bloquea antes de salir. */
export const EVM_READ_METHODS = new Set([
  'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_call', 'eth_getLogs', 'eth_getCode',
  'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getBlockByNumber',
]);
export const SOLANA_READ_METHODS = new Set([
  'getHealth', 'getSlot', 'getBalance', 'getAccountInfo', 'getTokenAccountsByOwner',
  'getSignaturesForAddress', 'getTransaction', 'getVersion',
]);

export interface RpcOptions {
  chain: string; endpoints: string[]; allow: ReadonlySet<string>;
  limiter?: RateLimiter; fetchImpl?: FetchLike; timeoutMs?: number;
  failThreshold?: number; cooldownMs?: number; now?: () => number;
}
interface EpState { url: string; host: string; failures: number; downUntil: number }

export class RpcClient {
  private o: RpcOptions;
  private eps: EpState[];
  private id = 0;
  constructor(o: RpcOptions) {
    if (!o.endpoints.length) throw new DexError('RPC_DOWN', o.chain, 'Sin endpoints RPC configurados');
    this.o = o;
    // El host (no la ruta) identifica el endpoint: la ruta puede contener la API key del proveedor.
    this.eps = o.endpoints.map(url => ({ url, host: new URL(url).host, failures: 0, downUntil: 0 }));
  }
  health() { const t = (this.o.now ?? Date.now)(); return this.eps.map(e => ({ host: e.host, failures: e.failures, cooling: e.downUntil > t })); }

  async call(method: string, params: unknown[] = []): Promise<any> {
    if (!this.o.allow.has(method))
      throw new DexError('BLOCKED_METHOD', this.o.chain, `Método RPC no permitido (solo lectura): ${method}`);
    const now = (this.o.now ?? Date.now)();
    const ready = this.eps.filter(e => e.downUntil <= now);
    const order = ready.length ? ready : this.eps; // si todos están en pausa, reintentar igualmente
    let last: DexError | undefined;
    for (const ep of order) {
      try {
        await this.o.limiter?.take();
        const r = await this.post(ep, method, params);
        ep.failures = 0; ep.downUntil = 0;
        return r;
      } catch (e) {
        if (!(e instanceof DexError)) throw e;
        if (e.code === 'RANGE' || e.code === 'UNSUPPORTED' || e.code === 'PROVIDER') throw e; // no mejora cambiando de endpoint
        last = e;
        if (++ep.failures >= (this.o.failThreshold ?? 3)) ep.downUntil = now + (this.o.cooldownMs ?? 30_000);
      }
    }
    if (last?.code === 'RATE_LIMIT') throw last;
    throw new DexError('RPC_DOWN', this.o.chain, 'Todos los endpoints RPC fallaron');
  }

  private async post(ep: EpState, method: string, params: unknown[]): Promise<any> {
    const f: FetchLike = this.o.fetchImpl ?? (globalThis.fetch as any);
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 10_000);
    let res; let body: string;
    try {
      res = await f(ep.url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }) });
      body = await res.text();
    } catch { throw new DexError('RPC_DOWN', this.o.chain, `Sin conexión con ${ep.host}`); }
    finally { clearTimeout(timer); }
    if (res.status === 429) throw new DexError('RATE_LIMIT', this.o.chain, `Límite de frecuencia en ${ep.host}`);
    if (res.status >= 500 || res.status === 403 || res.status === 401) throw new DexError('RPC_DOWN', this.o.chain, `HTTP ${res.status} en ${ep.host}`);
    let j: any; try { j = JSON.parse(body); } catch { throw new DexError('RPC_DOWN', this.o.chain, `Respuesta inválida de ${ep.host}`); }
    if (j.error) {
      const msg = String(j.error.message ?? ''); const code = j.error.code;
      if (code === -32601 || /method not found|not supported|unsupported/i.test(msg)) throw new DexError('UNSUPPORTED', this.o.chain, `${method} no soportado por el proveedor`);
      if (/range|too many results|exceed|limit.*(block|result)|more than \d+ results/i.test(msg) && method === 'eth_getLogs') throw new DexError('RANGE', this.o.chain, 'Rango de bloques demasiado grande');
      if (code === -32005 || code === 429 || /rate|too many requests|capacity/i.test(msg)) throw new DexError('RATE_LIMIT', this.o.chain, `Límite de frecuencia en ${ep.host}`);
      throw new DexError('PROVIDER', this.o.chain, `Error RPC ${code}: ${msg.slice(0, 120)}`);
    }
    return j.result;
  }
}
