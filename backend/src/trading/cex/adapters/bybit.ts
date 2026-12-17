import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

const RECV = '5000';
export const bybitSign = (secret: string, ts: string, key: string, query: string) =>
  createHmac('sha256', secret).update(ts + key + RECV + query).digest('hex');

const mapOrder = (o: any): Order => ({
  id: o.orderId, symbol: o.symbol, side: String(o.side).toLowerCase() as any, type: o.orderType,
  status: o.orderStatus, price: num(o.price), qty: num(o.qty), filledQty: num(o.cumExecQty),
  time: num(o.createdTime),
});

export const createBybit: AdapterFactory = (creds, opts = {}, http) => {
  const base = opts.sandbox ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
  const client = http ?? new HttpClient({ exchange: 'bybit', baseUrl: base, limiter: new RateLimiter(10, 10) });

  function check(j: any) {
    const c = j?.retCode;
    if (c === 0) return j.result;
    if (c === 10003 || c === 10004) throw new CexError('AUTH', 'bybit', 'API Key o Secret inválidos');
    if (c === 10005 || c === 10010) throw new CexError('PERMISSION', 'bybit', 'Permiso insuficiente o IP no autorizada');
    if (c === 10006 || c === 10018) throw new CexError('RATE_LIMIT', 'bybit', 'Límite de frecuencia');
    throw new CexError('EXCHANGE', 'bybit', `Error ${c}`);
  }
  async function signedRequest(method: 'GET'|'POST', path: string, payload: Record<string, unknown> = {}) {
    const query = method === 'GET' ? new URLSearchParams(Object.entries(payload).map(([k, v]) => [k, String(v)])).toString() : JSON.stringify(payload);
    const ts = String(Date.now());
    const headers = {
      'X-BAPI-API-KEY': creds.apiKey, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': RECV,
      'X-BAPI-SIGN': bybitSign(creds.apiSecret, ts, creds.apiKey, query),
    };
    const response = method === 'POST' ? await client.postOnce(path, headers, payload)
      : await client.get(`${path}${query ? '?' + query : ''}`, headers);
    return check(response.json);
  }
  async function signed(path: string, params: Record<string, string | number> = {}) {
    return signedRequest('GET', path, params);
  }

  const a: ExchangeAdapter = {
    id: 'bybit',
    capabilities: { balances: true, prices: true, positions: true, orders: true,
      permissionIntrospection: true, sandbox: true, passphraseRequired: false },

    async getPermissions(): Promise<PermissionReport> {
      const r = await signed('/v5/user/query-api');
      const perms: Record<string, string[]> = r.permissions ?? {};
      const flat = Object.entries(perms).flatMap(([k, v]) => (v ?? []).map(x => `${k}:${x}`));
      const readOnly = Number(r.readOnly) === 1;
      return { canRead: true, canTrade: !readOnly,
        canWithdraw: flat.some(x => /withdraw/i.test(x)),
        canTransfer: flat.some(x => /transfer/i.test(x)), verified: true, raw: flat };
    },
    async ping() { await signed('/v5/user/query-api'); },
    async getBalances(): Promise<Balance[]> {
      const r = await signed('/v5/account/wallet-balance', { accountType: 'UNIFIED' });
      return (r.list?.[0]?.coin ?? []).map((c: any) => {
        const total = num(c.walletBalance), locked = num(c.locked);
        return { asset: c.coin, free: Math.max(total - locked, 0), locked, total };
      }).filter((b: Balance) => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const { json } = await client.get('/v5/market/tickers?category=spot');
      const all = check(json).list.map((t: any) => ({ symbol: t.symbol, price: num(t.lastPrice) }));
      return symbols?.length ? all.filter((t: Ticker) => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> {
      const r = await signed('/v5/position/list', { category: 'linear', settleCoin: 'USDT' });
      return (r.list ?? []).filter((p: any) => num(p.size) > 0).map((p: any) => ({
        symbol: p.symbol, side: p.side === 'Buy' ? 'long' : 'short', size: num(p.size),
        entryPrice: num(p.avgPrice), unrealizedPnl: num(p.unrealisedPnl), leverage: num(p.leverage) }));
    },
    async getOpenOrders(symbol?: string) {
      const r = await signed('/v5/order/realtime', { category: 'spot', ...(symbol ? { symbol } : {}) });
      return (r.list ?? []).map(mapOrder);
    },
    async placeSpotOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
      if (!/^[A-Z0-9]{3,30}$/.test(input.symbol) || !Number.isFinite(input.quantity) || input.quantity <= 0)
        throw new CexError('UNSUPPORTED','bybit','Símbolo o cantidad inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','bybit','Precio LIMIT inválido');
      const body: Record<string,unknown>={category:'spot',symbol:input.symbol,side:input.side==='buy'?'Buy':'Sell',orderType:input.type==='market'?'Market':'Limit',qty:String(input.quantity),orderLinkId:input.clientOrderId};
      if(input.type==='limit'){body.price=String(input.price);body.timeInForce='GTC';}
      const r=await signedRequest('POST','/v5/order/create',body);
      return {orderId:String(r.orderId),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelSpotOrder(symbol:string,orderId:string):Promise<unknown>{
      if(!/^[A-Z0-9]{3,30}$/.test(symbol)||!orderId.trim()) throw new CexError('UNSUPPORTED','bybit','Símbolo u orderId inválidos');
      return signedRequest('POST','/v5/order/cancel',{category:'spot',symbol,orderId});
    },
    async getContractOpenOrders(symbol?:string):Promise<Order[]>{const r=await signed('/v5/order/realtime',{category:'linear',...(symbol?{symbol}:{})});return (r.list??[]).map(mapOrder);},
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(!/^[A-Z0-9]{3,30}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isInteger(input.leverage)||input.leverage<1||input.leverage>125) throw new CexError('UNSUPPORTED','bybit','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','bybit','Precio LIMIT inválido');
      if(input.reduceOnly && !((input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy'))) throw new CexError('UNSUPPORTED','bybit','Reduce-only debe cerrar la dirección de posición indicada');
      const body:Record<string,unknown>={category:input.contractType==='delivery'?'inverse':'linear',symbol:input.symbol,side:input.side==='buy'?'Buy':'Sell',orderType:input.type==='market'?'Market':'Limit',qty:String(input.quantity),timeInForce:'GTC',positionIdx:input.positionMode==='hedge'?(input.positionSide==='long'?1:2):0,orderLinkId:input.clientOrderId,reduceOnly:!!input.reduceOnly};
      if(input.type==='limit') body.price=String(input.price);
      if(!input.reduceOnly){if(input.takeProfit) body.takeProfit=String(input.takeProfit);if(input.stopLoss) body.stopLoss=String(input.stopLoss);if(input.takeProfit||input.stopLoss){body.tpslMode='Full';body.tpOrderType='Market';body.slOrderType='Market';}}
      const r=await signedRequest('POST','/v5/order/create',body);
      return {orderId:String(r.orderId),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{return signedRequest('POST','/v5/order/cancel',{category:'linear',symbol,orderId});},
    async setContractLeverage(symbol:string,leverage:number,marginMode:'isolated'|'cross'):Promise<unknown>{
      if(!Number.isInteger(leverage)||leverage<1||leverage>125) throw new CexError('UNSUPPORTED','bybit','Apalancamiento fuera de rango');
      await signedRequest('POST','/v5/position/switch-isolated',{category:'linear',symbol,tradeMode:marginMode==='isolated'?1:0,buyLeverage:String(leverage),sellLeverage:String(leverage)});
      return signedRequest('POST','/v5/position/set-leverage',{category:'linear',symbol,buyLeverage:String(leverage),sellLeverage:String(leverage)});
    },
    async getOrderHistory(q = {}) {
      const r = await signed('/v5/order/history', { category: 'spot', limit: q.limit ?? 50, ...(q.symbol ? { symbol: q.symbol } : {}) });
      return (r.list ?? []).map(mapOrder);
    },
  };
  return a;
};
