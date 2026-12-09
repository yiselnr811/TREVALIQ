import { randomUUID } from 'node:crypto';
import { assertNotSecret } from './address.ts';
import { createAdapter } from './adapters/index.ts';
import { DexError } from './errors.ts';
import { DEFAULT_MONITOR, classifyTransfers, diffSnapshots, snapshotOf, type MonitorConfig, type Snapshot } from './monitor.ts';
import { PriceService, priceId } from './prices.ts';
import type { AlertEvent, ChainAdapter, ChainId, Network, NormBalance, TokenRef } from './types.ts';

export interface WatchRecord {
  id: string; userId: string; chain: ChainId; network: Network; address: string; label?: string;
  tokens: TokenRef[];                       // watchlist ERC-20 (EVM)
  contracts: string[];                      // contratos vigilados (EVM)
  snapshot?: Snapshot; transferCursor?: string; contractCursors: Record<string, string>;
  status: 'ok' | 'rpc_down'; failures: number; lastOkAt?: number; lastError?: string; createdAt: number;
}
export interface WatchStore {
  save(r: WatchRecord): Promise<void>; get(id: string): Promise<WatchRecord | undefined>;
  delete(id: string): Promise<void>; listByUser(userId: string): Promise<WatchRecord[]>; listAll(): Promise<WatchRecord[]>;
}
export class MemoryWatchStore implements WatchStore {
  m = new Map<string, WatchRecord>();
  async save(r: WatchRecord) { this.m.set(r.id, r); }
  async get(id: string) { return this.m.get(id); }
  async delete(id: string) { this.m.delete(id); }
  async listByUser(u: string) { return [...this.m.values()].filter(r => r.userId === u); }
  async listAll() { return [...this.m.values()]; }
}

export const MAX_WATCHES_PER_USER = 20;
const DOWN_AFTER = 3;

export class WatchService {
  private store: WatchStore; private prices: PriceService; private mk: (c: ChainId, n: Network) => ChainAdapter; private cfg: MonitorConfig;
  private adapters = new Map<string, ChainAdapter>();
  constructor(store: WatchStore, o: { prices?: PriceService; adapterFactory?: (c: ChainId, n: Network) => ChainAdapter; monitor?: MonitorConfig } = {}) {
    this.store = store; this.prices = o.prices ?? new PriceService(); this.mk = o.adapterFactory ?? ((c, n) => createAdapter(c, n)); this.cfg = o.monitor ?? DEFAULT_MONITOR;
  }
  private adapter(c: ChainId, n: Network) { const k = `${c}/${n}`; let a = this.adapters.get(k); if (!a) { a = this.mk(c, n); this.adapters.set(k, a); } return a; }

  /** Registra una dirección PÚBLICA. Rechaza claves privadas/frases semilla sin repetirlas ni guardarlas. */
  async register(userId: string, i: { chain: ChainId; network?: Network; address: string; label?: string; tokens?: TokenRef[]; contracts?: string[] }) {
    assertNotSecret(i.address); if (i.label) assertNotSecret(i.label);
    const network = i.network ?? 'mainnet'; const a = this.adapter(i.chain, network);
    const address = a.validateAddress(i.address);
    const mine = await this.store.listByUser(userId);
    if (mine.length >= MAX_WATCHES_PER_USER) throw new DexError('LIMIT', i.chain, `Máximo ${MAX_WATCHES_PER_USER} direcciones por usuario`);
    const dup = mine.find(r => r.chain === i.chain && r.network === network && r.address.toLowerCase() === address.toLowerCase());
    if (dup) return dup;
    const rec: WatchRecord = { id: randomUUID(), userId, chain: i.chain, network, address, label: i.label?.slice(0, 60),
      tokens: (i.tokens ?? []).map(t => ({ ...t, address: a.validateAddress(t.address) })),
      contracts: (i.contracts ?? []).map(c => a.validateAddress(c)), contractCursors: {},
      status: 'ok', failures: 0, createdAt: Date.now() };
    await this.store.save(rec); return rec;
  }
  async remove(id: string, userId: string) {
    const r = await this.store.get(id);
    if (!r || r.userId !== userId) throw new DexError('INVALID_ADDRESS', 'service', 'Dirección no encontrada');
    await this.store.delete(id);
  }

  /** Un ciclo de supervisión (llamar desde un cron en Render). Devuelve eventos normalizados para el motor de alertas. */
  async poll(id: string): Promise<AlertEvent[]> {
    const r = await this.store.get(id); if (!r) return [];
    const a = this.adapter(r.chain, r.network); const events: AlertEvent[] = []; const now = Date.now();
    try {
      const head = (await a.ping()).head;
      const native = await a.getNativeBalance(r.address);
      const tk = await a.getTokenBalances(r.address, r.tokens);
      const balances: NormBalance[] = [native, ...tk.balances];
      const ids = balances.map(b => priceId(b.asset, r.network)); const px = await this.prices.getPrices(ids);
      balances.forEach((b, n) => { const p = px.get(ids[n]); if (p) { b.priceUsd = p.usd; b.valueUsd = p.usd * b.amount; if (p.symbol && b.asset.kind === 'token' && b.asset.symbol.endsWith('…')) b.asset.symbol = p.symbol; } });
      const snap = snapshotOf(balances);
      events.push(...diffSnapshots(r.chain, r.address, r.snapshot, snap, this.cfg, now));
      r.snapshot = snap;

      const page = await a.getTransfers(r.address, r.transferCursor);
      if (r.transferCursor) { // la primera lectura es línea base: no se alerta por historial
        const tpx = await this.prices.getPrices(page.txs.map(t => priceId(t.asset, r.network)));
        events.push(...classifyTransfers(page.txs, t => tpx.get(priceId(t.asset, r.network))?.usd, this.cfg, now));
      }
      r.transferCursor = page.cursor;

      if (a.getContractEvents) for (const c of r.contracts) {
        const cur = r.contractCursors[c];
        if (cur === undefined) { r.contractCursors[c] = String(head); continue; }
        const res = await a.getContractEvents(c, Number(cur) + 1);
        r.contractCursors[c] = res.cursor;
        if (res.events.length) events.push({ type: 'contract_activity', severity: 'info', chain: r.chain, address: c, at: now,
          message: `${res.events.length} evento(s) nuevos en el contrato vigilado`,
          data: { count: res.events.length, names: [...new Set(res.events.map(e => e.name))], sample: res.events.slice(0, 5) } });
      }
      if (r.status === 'rpc_down') events.push({ type: 'rpc_recovered', severity: 'info', chain: r.chain, address: r.address, at: now, message: 'Conexión RPC restablecida', data: {} });
      Object.assign(r, { status: 'ok', failures: 0, lastOkAt: now, lastError: undefined });
    } catch (e) {
      if (!(e instanceof DexError)) throw e;
      r.lastError = e.message;
      if (e.code === 'RATE_LIMIT') { /* transitorio: se reintenta en el siguiente ciclo */ }
      else if (++r.failures >= DOWN_AFTER && r.status !== 'rpc_down') {
        r.status = 'rpc_down';
        events.push({ type: 'rpc_down', severity: 'warning', chain: r.chain, address: r.address, at: now, message: `Fallo de conexión RPC (${r.chain}): ${e.message}`, data: { code: e.code, endpoints: a.health() } });
      }
    }
    await this.store.save(r); return events;
  }
}

/** Vista pública para la APK. */
export const toPublic = (r: WatchRecord) => ({ id: r.id, chain: r.chain, network: r.network, address: r.address, label: r.label,
  status: r.status, lastOkAt: r.lastOkAt, lastError: r.lastError, tokens: r.tokens.length, contracts: r.contracts.length });
