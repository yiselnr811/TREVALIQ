import { createHmac } from 'node:crypto';
import { CexError } from '../errors.ts';
import { HttpClient, RateLimiter, num } from '../http.ts';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker } from '../types.ts';

const b64hmac = (secret: string, s: string) => createHmac('sha256', secret).update(s).digest('base64');
export const kucoinSign = (secret: string, ts: string, method: string, endpoint: string, body = '') =>
  b64hmac(secret, ts + method + endpoint + body);

const mapOrder = (o: any): Order => ({
  id: o.id, symbol: o.symbol, side: o.side, type: o.type, status: o.isActive ? 'active' : 'done',
  price: num(o.price), qty: num(o.size), filledQty: num(o.dealSize), time: num(o.createdAt),
});

export const createKucoin: AdapterFactory = (creds, opts = {}, http) => {
  if (!creds.passphrase) throw new CexError('AUTH', 'kucoin', 'KuCoin requiere passphrase');
  if (opts.sandbox) throw new CexError('UNSUPPORTED', 'kucoin', 'Sandbox spot de KuCoin no disponible: usar mocks');
  const client = http ?? new HttpClient({ exchange: 'kucoin', baseUrl: 'https://api.kucoin.com',
    limiter: new RateLimiter(5, 5) });

  function check(j: any) {
    const c = String(j?.code);
    if (c === '200000') return j.data;
    if (['400003', '400004', '400005'].includes(c)) throw new CexError('AUTH', 'kucoin', 'API Key, Secret o Passphrase inválidos');
    if (['400006', '400007'].includes(c)) throw new CexError('PERMISSION', 'kucoin', 'IP no autorizada o permiso insuficiente');
    if (c === '429000') throw new CexError('RATE_LIMIT', 'kucoin', 'Límite de frecuencia');
    throw new CexError('EXCHANGE', 'kucoin', `Error ${c}`);
  }
  async function signed(path: string, params: Record<string, string | number> = {}) {
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const ep = path + (q ? '?' + q : '');
    const ts = String(Date.now());
    return check((await client.get(ep, {
      'KC-API-KEY': creds.apiKey, 'KC-API-SIGN': kucoinSign(creds.apiSecret, ts, 'GET', ep),
      'KC-API-TIMESTAMP': ts, 'KC-API-PASSPHRASE': b64hmac(creds.apiSecret, creds.passphrase!),
      'KC-API-KEY-VERSION': '2',
    })).json);
  }

  const a: ExchangeAdapter = {
    id: 'kucoin',
    capabilities: { balances: true, prices: true, positions: false, orders: true,
      permissionIntrospection: false, sandbox: false, passphraseRequired: true },

    // KuCoin no expone los permisos de la propia key: verified=false => el servicio exige atestación.
    async getPermissions(): Promise<PermissionReport> {
      await signed('/api/v1/accounts');
      return { canRead: true, canTrade: false, canWithdraw: false, canTransfer: false, verified: false, raw: [] };
    },
    async ping() { await signed('/api/v1/accounts'); },
    async getBalances(): Promise<Balance[]> {
      const d: any[] = await signed('/api/v1/accounts');
      const m = new Map<string, Balance>();
      for (const r of d) {
        const b = m.get(r.currency) ?? { asset: r.currency, free: 0, locked: 0, total: 0 };
        b.free += num(r.available); b.locked += num(r.holds); b.total += num(r.balance);
        m.set(r.currency, b);
      }
      return [...m.values()].filter(b => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const { json } = await client.get('/api/v1/market/allTickers');
      const all = check(json).ticker.map((t: any) => ({ symbol: t.symbol, price: num(t.last) }));
      return symbols?.length ? all.filter((t: Ticker) => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> { return []; }, // futuros = otro host (fase posterior)
    async getOpenOrders(symbol?: string) {
      return (await signed('/api/v1/orders', { status: 'active', ...(symbol ? { symbol } : {}) })).items.map(mapOrder);
    },
    async getOrderHistory(q = {}) {
      return (await signed('/api/v1/orders', { status: 'done', pageSize: q.limit ?? 50,
        ...(q.symbol ? { symbol: q.symbol } : {}) })).items.map(mapOrder);
    },
  };
  return a;
};
