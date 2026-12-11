import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker } from '../types';

export const weexSign = (secret: string, timestamp: string, method: string, requestPath: string) =>
  createHmac('sha256', secret)
    .update(timestamp + method.toUpperCase() + requestPath)
    .digest('base64');

const mapPosition = (p: any): Position => ({
  symbol: String(p.symbol), side: String(p.side).toUpperCase() === 'LONG' ? 'long' : 'short',
  size: num(p.size), entryPrice: num(p.openValue) / Math.max(num(p.size), Number.EPSILON),
  unrealizedPnl: num(p.unrealizePnl), leverage: num(p.leverage),
});

/** WEEX read-only adapter. Spot y Futures usan dominios separados; solo GET. */
export const createWeex: AdapterFactory = (creds, _opts = {}, http) => {
  if (!creds.passphrase) throw new CexError('AUTH', 'weex', 'WEEX requiere API Passphrase');
  const spot = http ?? new HttpClient({
    exchange: 'weex', baseUrl: 'https://api-spot.weex.com', limiter: new RateLimiter(4, 4),
  });
  const futures = new HttpClient({
    exchange: 'weex', baseUrl: 'https://api-contract.weex.com', limiter: new RateLimiter(4, 4),
  });

  async function request(client: HttpClient, path: string) {
    const ts = String(Date.now());
    const signature = weexSign(creds.apiSecret, ts, 'GET', path);
    const { json } = await client.get(path, {
      'ACCESS-KEY': creds.apiKey,
      'ACCESS-SIGN': signature,
      'ACCESS-PASSPHRASE': creds.passphrase!,
      'ACCESS-TIMESTAMP': ts,
      'Content-Type': 'application/json',
    });
    if (json?.code !== undefined && ![0, '0', '00000', 200, '200'].includes(json.code)) {
      const c = String(json.code);
      if (/auth|sign|key|passphrase|timestamp/i.test(String(json.msg ?? c)))
        throw new CexError('AUTH', 'weex', 'Credenciales, firma o reloj WEEX inválidos');
      if (/limit|too many/i.test(String(json.msg ?? c)))
        throw new CexError('RATE_LIMIT', 'weex', 'Límite de frecuencia WEEX');
      throw new CexError('EXCHANGE', 'weex', 'WEEX rechazó la consulta');
    }
    return json?.data ?? json;
  }

  const adapter: ExchangeAdapter = {
    id: 'weex',
    capabilities: {
      balances: true, prices: true, positions: true, orders: false,
      permissionIntrospection: false, sandbox: false, passphraseRequired: true,
    },
    async getPermissions(): Promise<PermissionReport> {
      const [spotAccount, futuresConfig] = await Promise.all([
        request(spot, '/api/v3/account'),
        request(futures, '/capi/v3/account/accountConfig'),
      ]);
      const raw: string[] = Array.isArray(spotAccount?.permissions)
        ? spotAccount.permissions.map(String) : [];
      return {
        canRead: true,
        canTrade: !!(spotAccount?.canTrade || futuresConfig?.canTrade),
        canWithdraw: !!(spotAccount?.canWithdraw || futuresConfig?.canWithdraw),
        canTransfer: raw.some(p => /transfer/i.test(p)),
        verified: false, // WEEX no confirma en estas respuestas todos los permisos de transferencia
        raw,
      };
    },
    async ping() { await request(spot, '/api/v3/account'); },
    async getBalances(): Promise<Balance[]> {
      const [s, f] = await Promise.all([
        request(spot, '/api/v3/account'),
        request(futures, '/capi/v3/account/balance'),
      ]);
      const rows = [
        ...(Array.isArray(s?.balances) ? s.balances.map((b: any) => ({
          asset: String(b.asset), free: num(b.free), locked: num(b.locked),
        })) : []),
        ...(Array.isArray(f) ? f.map((b: any) => ({
          asset: String(b.asset), free: num(b.availableBalance), locked: num(b.frozen),
        })) : []),
      ];
      return rows.map(b => ({ ...b, total: b.free + b.locked })).filter(b => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const r = await request(spot, '/api/v3/ticker/price');
      const rows = Array.isArray(r) ? r : (r?.data ?? []);
      const all = rows.map((t: any) => ({ symbol: String(t.symbol), price: num(t.price) }));
      return symbols?.length ? all.filter((t: Ticker) => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> {
      const r = await request(futures, '/capi/v3/account/position/allPosition');
      const rows = Array.isArray(r) ? r : (r?.list ?? []);
      return rows.filter((p: any) => num(p.size) > 0).map(mapPosition);
    },
    async getOpenOrders(): Promise<Order[]> {
      throw new CexError('UNSUPPORTED', 'weex', 'Consulta de órdenes abiertas no está habilitada en esta versión');
    },
    async getOrderHistory(): Promise<Order[]> {
      throw new CexError('UNSUPPORTED', 'weex', 'Historial de órdenes no está habilitado en esta versión');
    },
  };
  return adapter;
};
