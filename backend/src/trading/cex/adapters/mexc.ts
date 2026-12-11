import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker } from '../types';

export const mexcSign = (secret: string, query: string) =>
  createHmac('sha256', secret).update(query).digest('hex');

const mapOrder = (o: any): Order => ({
  id: String(o.orderId), symbol: String(o.symbol), side: String(o.side).toLowerCase() as any,
  type: String(o.type), status: String(o.status), price: num(o.price), qty: num(o.origQty),
  filledQty: num(o.executedQty), time: num(o.time ?? o.updateTime),
});

/** MEXC Spot adapter. Solo usa GET; no implementa órdenes, retiros ni transferencias. */
export const createMexc: AdapterFactory = (creds, _opts = {}, http) => {
  const client = http ?? new HttpClient({
    exchange: 'mexc', baseUrl: 'https://api.mexc.com', limiter: new RateLimiter(5, 5),
  });

  function check(j: any): any {
    if (j && typeof j.code === 'number' && j.code !== 0 && j.code !== 200) {
      if ([-2014, -2015, 700003, 700004].includes(j.code))
        throw new CexError('AUTH', 'mexc', 'API Key, Secret o IP no autorizada');
      if ([-1003, -1015].includes(j.code))
        throw new CexError('RATE_LIMIT', 'mexc', 'Límite de frecuencia');
      throw new CexError('EXCHANGE', 'mexc', `Error MEXC ${j.code}`);
    }
    return j;
  }

  async function signed(path: string, params: Record<string, string | number> = {}) {
    const query = new URLSearchParams(Object.entries({
      ...params, recvWindow: 5000, timestamp: Date.now(),
    }).map(([k, v]) => [k, String(v)])).toString();
    const { json } = await client.get(`${path}?${query}&signature=${mexcSign(creds.apiSecret, query)}`,
      { 'X-MEXC-APIKEY': creds.apiKey });
    return check(json);
  }
  async function pub(path: string) {
    const { json } = await client.get(path);
    return check(json);
  }

  const adapter: ExchangeAdapter = {
    id: 'mexc',
    capabilities: {
      balances: true, prices: true, positions: false, orders: true,
      permissionIntrospection: false, sandbox: false, passphraseRequired: false,
    },
    async getPermissions(): Promise<PermissionReport> {
      const r = await signed('/api/v3/account');
      const raw: string[] = Array.isArray(r.permissions) ? r.permissions.map(String) : [];
      return {
        canRead: true,
        // canTrade/canWithdraw del endpoint son flags de la cuenta, no permisos granulares de la API key.\n        canTrade: false,
        canWithdraw: false,
        canTransfer: false,
        verified: false, // MEXC no expone aquí una verificación completa del permiso de transferencias
        raw,
      };
    },
    async ping() { await signed('/api/v3/account'); },
    async getBalances(): Promise<Balance[]> {
      const r = await signed('/api/v3/account');
      return (r.balances ?? []).map((b: any) => ({
        asset: String(b.asset), free: num(b.free), locked: num(b.locked),
        total: num(b.free) + num(b.locked),
      })).filter((b: Balance) => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const r = await pub('/api/v3/ticker/price');
      const all = (r as any[]).map(t => ({ symbol: String(t.symbol), price: num(t.price) }));
      return symbols?.length ? all.filter(t => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> { return []; },
    async getOpenOrders(symbol?: string): Promise<Order[]> {
      if (!symbol) throw new CexError('UNSUPPORTED', 'mexc', 'MEXC requiere symbol para consultar órdenes abiertas');\n      const r = await signed('/api/v3/openOrders', { symbol });
      return (r as any[]).map(mapOrder);
    },
    async getOrderHistory(q = {}): Promise<Order[]> {
      if (!q.symbol) throw new CexError('UNSUPPORTED', 'mexc', 'MEXC requiere symbol para consultar el historial');
      const r = await signed('/api/v3/allOrders', { symbol: q.symbol, limit: q.limit ?? 100 });
      return (r as any[]).map(mapOrder);
    },
  };
  return adapter;
};
