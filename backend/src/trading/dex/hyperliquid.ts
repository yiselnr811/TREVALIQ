import { DexError } from './errors';

const INFO_URL = 'https://api.hyperliquid.xyz/info';
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
type FetchLike = (url: string, init?: any) => Promise<{ status: number; text(): Promise<string> }>;

export interface HyperliquidPosition {
  coin: string; side: 'long' | 'short'; size: number; entryPrice: number;
  markPrice: number; unrealizedPnl: number; leverage: number;
}

/**
 * Hyperliquid Info API. POST está limitado a consultas de información:
 * no se importa exchange endpoint, signing ni métodos de órdenes.
 */
export class HyperliquidReadService {
  private fetcher: FetchLike;
  constructor(fetchImpl?: FetchLike) {
    this.fetcher = fetchImpl ?? (globalThis.fetch as any);
  }

  private async info<T>(payload: Record<string, unknown>): Promise<T> {
    const allowed = new Set([
      'allMids', 'metaAndAssetCtxs', 'clearinghouseState',
      'spotClearinghouseState', 'openOrders', 'userFills',
    ]);
    if (!allowed.has(String(payload.type)))
      throw new DexError('BLOCKED_METHOD', 'hyperliquid', 'Consulta Hyperliquid no permitida');
    let response: { status: number; text(): Promise<string> };
    try {
      response = await this.fetcher(INFO_URL, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new DexError('RPC_DOWN', 'hyperliquid', 'No se pudo conectar con Hyperliquid');
    }
    if (response.status === 429) throw new DexError('RATE_LIMIT', 'hyperliquid', 'Límite de consultas Hyperliquid');
    if (response.status !== 200) throw new DexError('RPC_DOWN', 'hyperliquid', `Hyperliquid HTTP ${response.status}`);
    try { return JSON.parse(await response.text()) as T; }
    catch { throw new DexError('PROVIDER', 'hyperliquid', 'Respuesta inválida de Hyperliquid'); }
  }

  private address(user: string): string {
    if (!ADDRESS.test(user)) throw new DexError('INVALID_ADDRESS', 'hyperliquid', 'Dirección pública EVM no válida');
    return user;
  }

  async markets() {
    const [mids, metaCtx] = await Promise.all([
      this.info<Record<string, string>>({ type: 'allMids' }),
      this.info<any>({ type: 'metaAndAssetCtxs' }),
    ]);
    const universe = metaCtx?.[0]?.universe ?? [];
    const contexts = metaCtx?.[1] ?? [];
    return Object.entries(mids).map(([coin, raw]) => {
      const index = universe.findIndex((a: any) => a.name === coin);
      const ctx = index >= 0 ? contexts[index] : undefined;
      return {
        symbol: coin, assetIndex: index, mid: Number(raw),
        markPrice: Number(ctx?.markPx ?? raw),
        oraclePrice: Number(ctx?.oraclePx ?? 0),
        funding: Number(ctx?.funding ?? 0),
        openInterest: Number(ctx?.openInterest ?? 0),
        dayVolume: Number(ctx?.dayNtlVlm ?? 0),
      };
    }).filter(x => Number.isFinite(x.mid));
  }

  async account(userInput: string) {
    const user = this.address(userInput);
    const [perp, spot, orders] = await Promise.all([
      this.info<any>({ type: 'clearinghouseState', user }),
      this.info<any>({ type: 'spotClearinghouseState', user }),
      this.info<any[]>({ type: 'openOrders', user }),
    ]);
    const positions: HyperliquidPosition[] = (perp?.assetPositions ?? [])
      .map((entry: any) => entry.position)
      .filter((p: any) => Number(p?.szi ?? 0) !== 0)
      .map((p: any) => ({
        coin: String(p.coin),
        side: Number(p.szi) > 0 ? 'long' : 'short',
        size: Math.abs(Number(p.szi)),
        entryPrice: Number(p.entryPx ?? 0),
        markPrice: Number(p.positionValue ?? 0) / Math.max(Math.abs(Number(p.szi)), Number.EPSILON),
        unrealizedPnl: Number(p.unrealizedPnl ?? 0),
        leverage: Number(p.leverage?.value ?? 0),
      }));
    return {
      address: user,
      accountValue: Number(perp?.marginSummary?.accountValue ?? 0),
      totalMarginUsed: Number(perp?.marginSummary?.totalMarginUsed ?? 0),
      withdrawable: Number(perp?.withdrawable ?? 0),
      positions,
      spotBalances: (spot?.balances ?? []).map((b: any) => ({
        coin: String(b.coin), total: Number(b.total), hold: Number(b.hold),
      })),
      openOrders: (orders ?? []).map((o: any) => ({
        coin: String(o.coin), side: o.side === 'B' ? 'buy' : 'sell',
        price: Number(o.limitPx), size: Number(o.sz), orderId: String(o.oid), timestamp: Number(o.timestamp),
      })),
    };
  }

  async fills(userInput: string) {
    const user = this.address(userInput);
    const rows = await this.info<any[]>({ type: 'userFills', user });
    return (rows ?? []).map((f: any) => ({
      coin: String(f.coin), side: f.side === 'B' ? 'buy' : 'sell',
      price: Number(f.px), size: Number(f.sz), fee: Number(f.fee ?? 0),
      realizedPnl: Number(f.closedPnl ?? 0), time: Number(f.time), hash: String(f.hash ?? ''),
    }));
  }
}
