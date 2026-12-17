import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

export const okxSign = (secret: string, ts: string, method: string, path: string, body = '') =>
  createHmac('sha256', secret).update(ts + method + path + body).digest('base64');

const mapOrder = (o: any): Order => ({
  id: o.ordId, symbol: o.instId, side: o.side, type: o.ordType, status: o.state,
  price: num(o.px), qty: num(o.sz), filledQty: num(o.accFillSz), time: num(o.cTime),
});

export const createOkx: AdapterFactory = (creds, opts = {}, http) => {
  if (!creds.passphrase) throw new CexError('AUTH', 'okx', 'OKX requiere passphrase');
  const client = http ?? new HttpClient({ exchange: 'okx', baseUrl: 'https://www.okx.com',
    limiter: new RateLimiter(5, 5) });

  function check(j: any) {
    const c = String(j?.code);
    if (c === '0') return j.data;
    if (['50100', '50103', '50104', '50105', '50111', '50113'].includes(c))
      throw new CexError('AUTH', 'okx', 'API Key, Secret o Passphrase inválidos');
    if (['50110', '50114', '50120'].includes(c)) throw new CexError('PERMISSION', 'okx', 'IP no autorizada o permiso insuficiente');
    if (c === '50011' || c === '50061') throw new CexError('RATE_LIMIT', 'okx', 'Límite de frecuencia');
    throw new CexError('EXCHANGE', 'okx', `Error ${c}`);
  }
  async function signedRequest(method:'GET'|'POST',path:string,params:Record<string,string|number>={},body?:Record<string,unknown>) {
    const q = new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])).toString();
    const full = path + (q ? '?' + q : '');
    const bodyText = body ? JSON.stringify(body) : '';
    const ts = new Date().toISOString();
    const h: Record<string,string> = {
      'OK-ACCESS-KEY':creds.apiKey,'OK-ACCESS-SIGN':okxSign(creds.apiSecret,ts,method,full,bodyText),
      'OK-ACCESS-TIMESTAMP':ts,'OK-ACCESS-PASSPHRASE':creds.passphrase!,
    };
    if(opts.sandbox) h['x-simulated-trading']='1';
    const response=method==='POST'?await client.postOnce(full,h,body):await client.get(full,h);
    return check(response.json);
  }
  async function signed(path:string,params:Record<string,string|number>={}) { return signedRequest('GET',path,params); }

  const a: ExchangeAdapter = {
    id: 'okx',
    capabilities: { balances: true, prices: true, positions: true, orders: true,
      permissionIntrospection: true, sandbox: true, passphraseRequired: true },

    async getPermissions(): Promise<PermissionReport> {
      const d = await signed('/api/v5/account/config');
      const raw = String(d?.[0]?.perm ?? '').split(',').map((s: string) => s.trim()).filter(Boolean);
      return { canRead: raw.length > 0, canTrade: raw.includes('trade'),
        canWithdraw: raw.includes('withdraw'), canTransfer: raw.includes('withdraw'), verified: true, raw };
    },
    async ping() { await signed('/api/v5/account/config'); },
    async getBalances(): Promise<Balance[]> {
      const d = await signed('/api/v5/account/balance');
      return (d?.[0]?.details ?? []).map((c: any) => ({ asset: c.ccy, free: num(c.availBal),
        locked: num(c.frozenBal), total: num(c.eq) })).filter((b: Balance) => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const { json } = await client.get('/api/v5/market/tickers?instType=SPOT');
      const all = check(json).map((t: any) => ({ symbol: t.instId, price: num(t.last) }));
      return symbols?.length ? all.filter((t: Ticker) => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> {
      const d = await signed('/api/v5/account/positions');
      return d.filter((p: any) => num(p.pos) !== 0).map((p: any) => ({
        symbol: p.instId, side: p.posSide === 'long' ? 'long' : p.posSide === 'short' ? 'short' : 'net',
        size: Math.abs(num(p.pos)), entryPrice: num(p.avgPx), unrealizedPnl: num(p.upl), leverage: num(p.lever) }));
    },
    async getOpenOrders(symbol?: string) {
      return (await signed('/api/v5/trade/orders-pending', symbol ? { instId: symbol } : {})).map(mapOrder);
    },
    async placeSpotOrder(input:PlaceOrderInput):Promise<PlaceOrderResult>{
      if(!/^[A-Z0-9-]{3,30}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0) throw new CexError('UNSUPPORTED','okx','Símbolo o cantidad inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','okx','Precio LIMIT inválido');
      const body:Record<string,unknown>={instId:input.symbol,tdMode:'cash',side:input.side,ordType:input.type==='market'?'market':'limit',sz:String(input.quantity),clOrdId:input.clientOrderId};
      if(input.type==='limit') body.px=String(input.price);
      const r=await signedRequest('POST','/api/v5/trade/order',{},body);
      const item=r?.[0]; if(item?.sCode && item.sCode!=='0') throw new CexError('EXCHANGE','okx','OKX rechazó la orden: '+String(item.sMsg??item.sCode));
      return {orderId:String(item?.ordId??''),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelSpotOrder(symbol:string,orderId:string):Promise<unknown>{
      if(!symbol||!orderId) throw new CexError('UNSUPPORTED','okx','Símbolo u orderId inválidos');
      const r=await signedRequest('POST','/api/v5/trade/cancel-order',{}, {instId:symbol,ordId:orderId});
      const item=r?.[0]; if(item?.sCode && item.sCode!=='0') throw new CexError('EXCHANGE','okx','OKX rechazó la cancelación: '+String(item.sMsg??item.sCode));
      return item;
    },
    async getContractOpenOrders(symbol?:string):Promise<Order[]>{return (await signed('/api/v5/trade/orders-pending',{instType:'SWAP',...(symbol?{instId:symbol}:{})})).map(mapOrder);},
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(!/^[A-Z0-9-]{3,40}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isFinite(input.leverage)||input.leverage<1||input.leverage>125) throw new CexError('UNSUPPORTED','okx','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','okx','Precio LIMIT inválido');
      if(input.reduceOnly&&!((input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy'))) throw new CexError('UNSUPPORTED','okx','Reduce-only debe cerrar la dirección indicada');
      const instId=input.contractType==='delivery'?input.symbol:(input.symbol.endsWith('-SWAP')?input.symbol:input.symbol+'-SWAP');
      const tdMode=input.marginMode==='isolated'?'isolated':'cross';
      const body:Record<string,unknown>={instId,tdMode,side:input.side,ordType:input.type,sz:String(input.quantity),clOrdId:input.clientOrderId,reduceOnly:!!input.reduceOnly,posSide:input.positionMode==='hedge'?input.positionSide:'net'};
      if(input.type==='limit') body.px=String(input.price);
      if(!input.reduceOnly){if(input.takeProfit||input.stopLoss){body.attachAlgoOrds=[{...(input.takeProfit?{tpTriggerPx:String(input.takeProfit),tpOrdPx:'-1'}:{}),...(input.stopLoss?{slTriggerPx:String(input.stopLoss),slOrdPx:'-1'}:{})}];}}
      const r=await signedRequest('POST','/api/v5/trade/order',{},body);const item=r?.[0];
      if(item?.sCode&&item.sCode!=='0') throw new CexError('EXCHANGE','okx','OKX rechazó el contrato: '+String(item.sMsg??item.sCode));
      return {orderId:String(item?.ordId??''),symbol:instId,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{
      const instId=symbol.endsWith('-SWAP')?symbol:symbol+'-SWAP';
      const r=await signedRequest('POST','/api/v5/trade/cancel-order',{}, {instId,ordId:orderId});const item=r?.[0];
      if(item?.sCode&&item.sCode!=='0') throw new CexError('EXCHANGE','okx','OKX rechazó la cancelación: '+String(item.sMsg??item.sCode));
      return item;
    },
    async setContractLeverage(symbol:string,leverage:number,marginMode:'isolated'|'cross'):Promise<unknown>{
      if(!Number.isFinite(leverage)||leverage<1||leverage>125) throw new CexError('UNSUPPORTED','okx','Apalancamiento fuera de rango');
      const instId=symbol.endsWith('-SWAP')?symbol:symbol+'-SWAP';
      return signedRequest('POST','/api/v5/account/set-leverage',{}, {instId,lever:String(leverage),mgnMode:marginMode});
    },
    async getOrderHistory(q = {}) {
      return (await signed('/api/v5/trade/orders-history',
        { instType: 'SPOT', limit: q.limit ?? 50, ...(q.symbol ? { instId: q.symbol } : {}) })).map(mapOrder);
    },
  };
  return a;
};
