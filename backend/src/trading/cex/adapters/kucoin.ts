import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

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
  const client = http ?? new HttpClient({ exchange: 'kucoin', baseUrl: 'https://api.kucoin.com', limiter: new RateLimiter(5, 5) });
  const futuresClient=new HttpClient({exchange:'kucoin',baseUrl:'https://api-futures.kucoin.com',limiter:new RateLimiter(4,4)});

  function check(j: any) {
    const c = String(j?.code);
    if (c === '200000') return j.data;
    if (['400003', '400004', '400005'].includes(c)) throw new CexError('AUTH', 'kucoin', 'API Key, Secret o Passphrase inválidos');
    if (['400006', '400007'].includes(c)) throw new CexError('PERMISSION', 'kucoin', 'IP no autorizada o permiso insuficiente');
    if (c === '429000') throw new CexError('RATE_LIMIT', 'kucoin', 'Límite de frecuencia');
    throw new CexError('EXCHANGE', 'kucoin', `Error ${c}`);
  }
  async function signedRequest(method:'GET'|'POST'|'DELETE',path:string,params:Record<string,string|number>={},body?:Record<string,unknown>) {
    const q=new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])).toString();
    const ep=path+(q?'?'+q:''); const bodyText=body?JSON.stringify(body):''; const ts=String(Date.now());
    const headers={'KC-API-KEY':creds.apiKey,'KC-API-SIGN':kucoinSign(creds.apiSecret,ts,method,ep,bodyText),
      'KC-API-TIMESTAMP':ts,'KC-API-PASSPHRASE':b64hmac(creds.apiSecret,creds.passphrase!),'KC-API-KEY-VERSION':'2'};
    const response=method==='POST'?await client.postOnce(ep,headers,body):method==='DELETE'?await client.delete(ep,headers,body):await client.get(ep,headers);
    return check(response.json);
  }
  async function signed(path:string,params:Record<string,string|number>={}) { return signedRequest('GET',path,params); }
  async function signedFutures(method:'GET'|'POST'|'DELETE',path:string,body?:Record<string,unknown>){
    const bodyText=body?JSON.stringify(body):'';const ts=String(Date.now());
    const headers={'KC-API-KEY':creds.apiKey,'KC-API-SIGN':kucoinSign(creds.apiSecret,ts,method,path,bodyText),'KC-API-TIMESTAMP':ts,
      'KC-API-PASSPHRASE':b64hmac(creds.apiSecret,creds.passphrase!),'KC-API-KEY-VERSION':'2'};
    const response=method==='POST'?await futuresClient.postOnce(path,headers,body):method==='DELETE'?await futuresClient.delete(path,headers,body):await futuresClient.get(path,headers);
    return check(response.json);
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
    async getPositions(): Promise<Position[]> {const r=await signedFutures('GET','/api/v1/positions');return (Array.isArray(r)?r:[]).filter((p:any)=>Number(p.currentQty)!==0).map((p:any)=>({symbol:String(p.symbol),side:Number(p.currentQty)>0?'long':'short',size:Math.abs(num(p.currentQty)),entryPrice:num(p.avgEntryPrice),unrealizedPnl:num(p.unrealisedPnl),leverage:num(p.leverage)}));},
    async getOpenOrders(symbol?: string) {
      return (await signed('/api/v1/orders', { status: 'active', ...(symbol ? { symbol } : {}) })).items.map(mapOrder);
    },
    async placeSpotOrder(input:PlaceOrderInput):Promise<PlaceOrderResult>{
      if(!/^[A-Z0-9-]{3,30}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0) throw new CexError('UNSUPPORTED','kucoin','Símbolo o cantidad inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','kucoin','Precio LIMIT inválido');
      if(input.takeProfit||input.stopLoss) throw new CexError('UNSUPPORTED','kucoin','TP/SL condicionales aún no están integrados para KuCoin Futures.');
      const body:Record<string,unknown>={clientOid:input.clientOrderId,symbol:input.symbol,side:input.side,type:input.type==='market'?'market':'limit',size:String(input.quantity)};
      if(input.type==='limit'){body.price=String(input.price);body.timeInForce='GTC';}
      const r=await signedRequest('POST','/api/v1/orders',{},body);
      return {orderId:String(r.orderId),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelSpotOrder(symbol:string,orderId:string):Promise<unknown>{
      if(!symbol||!orderId) throw new CexError('UNSUPPORTED','kucoin','Símbolo u orderId inválidos');
      return signedRequest('DELETE','/api/v1/orders/'+encodeURIComponent(orderId));
    },
    async getContractOpenOrders():Promise<Order[]>{const r=await signedFutures('GET','/api/v1/orders?status=active');return (r?.items??[]).map((o:any)=>({id:String(o.id),symbol:o.symbol,side:o.side,type:o.type,status:o.status??'active',price:num(o.price),qty:num(o.size),filledQty:num(o.filledSize),time:num(o.createdAt)}));},
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(!/^[A-Z0-9-]{3,40}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isInteger(input.leverage)||input.leverage<1||input.leverage>100) throw new CexError('UNSUPPORTED','kucoin','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','kucoin','Precio LIMIT inválido');
      if(input.reduceOnly&&!((input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy'))) throw new CexError('UNSUPPORTED','kucoin','Reduce-only debe cerrar la dirección indicada');
      const body:Record<string,unknown>={clientOid:input.clientOrderId,symbol:input.symbol,marginMode:input.marginMode.toUpperCase(),leverage:input.leverage,positionSide:input.positionMode==='hedge'?input.positionSide.toUpperCase():'BOTH',side:input.side,type:input.type,size:input.quantity,reduceOnly:!!input.reduceOnly};
      if(input.type==='limit'){body.price=String(input.price);body.timeInForce='GTC';}
      const r=await signedFutures('POST','/api/v1/orders',body);
      return {orderId:String(r.orderId),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{return signedFutures('DELETE','/api/v1/orders/'+encodeURIComponent(orderId));},
    async getOrderHistory(q = {}) {
      return (await signed('/api/v1/orders', { status: 'done', pageSize: q.limit ?? 50,
        ...(q.symbol ? { symbol: q.symbol } : {}) })).items.map(mapOrder);
    },
  };
  return a;
};
