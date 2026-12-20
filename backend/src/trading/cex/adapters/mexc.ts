import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

export const mexcSign = (secret: string, query: string) =>
  createHmac('sha256', secret).update(query).digest('hex');
export const mexcContractSign = (secret: string, apiKey: string, timestamp: string, params: string) =>
  createHmac('sha256', secret).update(apiKey + timestamp + params).digest('hex');

const mapOrder = (o: any): Order => ({
  id: String(o.orderId), symbol: String(o.symbol), side: String(o.side).toLowerCase() as any,
  type: String(o.type), status: String(o.status), price: num(o.price), qty: num(o.origQty),
  filledQty: num(o.executedQty), time: num(o.time ?? o.updateTime),
});

const mapFuturePosition = (p: any): Position => ({
  symbol: String(p.symbol),
  side: Number(p.positionType) === 1 ? 'long' : 'short',
  size: num(p.holdVol),
  entryPrice: num(p.holdAvgPrice),
  leverage: num(p.leverage),
});

/** MEXC Spot: ejecución y cancelación; USDT Futures: consultas de cuenta y posiciones. */
export const createMexc: AdapterFactory = (creds, _opts = {}, http) => {
  const spot = http ?? new HttpClient({
    exchange: 'mexc', baseUrl: 'https://api.mexc.com', limiter: new RateLimiter(5, 5),
  });
  const futures = new HttpClient({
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

  async function signedSpot(path: string, params: Record<string, string | number> = {}, method: 'GET' | 'POST' | 'DELETE' = 'GET') {
    const query = new URLSearchParams(Object.entries({ ...params, recvWindow: 5000, timestamp: Date.now() }).map(([k, v]) => [k, String(v)])).toString();
    const signedPath = path + '?' + query + '&signature=' + mexcSign(creds.apiSecret, query);
    const headers = { 'X-MEXC-APIKEY': creds.apiKey };
    const response = method === 'POST' ? await spot.postOnce(signedPath, headers) : method === 'DELETE' ? await spot.delete(signedPath, headers) : await spot.get(signedPath, headers);
    return check(response.json);
  }
  async function signedFutures(path: string, params: Record<string, string | number> = {}, method:'GET'|'POST'|'DELETE'='GET') {
    const timestamp=String(Date.now());
    const bodyText=method==='POST'?JSON.stringify(params):'';
    const sorted=Object.entries(params).sort(([a],[b])=>a.localeCompare(b));
    const query=new URLSearchParams(sorted.map(([k,v])=>[k,String(v)])).toString();
    const signText=method==='POST'?bodyText:query;
    const signature=mexcContractSign(creds.apiSecret,creds.apiKey,timestamp,signText);
    const headers={ApiKey:creds.apiKey,'Request-Time':timestamp,Signature:signature,'Content-Type':'application/json','Recv-Window':'10000'};
    const response=method==='POST'?await futures.postOnce(path,headers,params):method==='DELETE'?await futures.delete(path+(query?'?'+query:''),headers):await futures.get(path+(query?'?'+query:''),headers);
    const json=response.json;
    if (json?.success === false || (json?.code !== undefined && Number(json.code) !== 0)) {
      if (/api.?key|sign|permission|auth/i.test(String(json?.message ?? '')))
        throw new CexError('PERMISSION', 'mexc', 'API Futures sin permiso de lectura o firma inválida');
      throw new CexError('EXCHANGE', 'mexc', 'MEXC Futures rechazó la consulta');
    }
    return json?.data;
  }
  async function pubSpot(path: string) {
    const { json } = await spot.get(path);
    return check(json);
  }
  async function pubFutures(path: string) {
    const { json } = await futures.get(path);
    if (json?.success === false) throw new CexError('EXCHANGE', 'mexc', 'Error en datos públicos de Futures');
    return json?.data;
  }

  const adapter: ExchangeAdapter = {
    id: 'mexc',
    capabilities: {
      balances: true, prices: true, positions: true, orders: true,
      permissionIntrospection: false, sandbox: false, passphraseRequired: false,
    },
    async getPermissions(): Promise<PermissionReport> {
      const r = await signedSpot('/api/v3/account');
      const raw: string[] = Array.isArray(r.permissions) ? r.permissions.map(String) : [];
      return {
        canRead: true,
        // Estos flags describen la cuenta, no permiten comprobar el alcance de escritura de la API key.
        canTrade: false, canWithdraw: false, canTransfer: false, verified: false, raw,
      };
    },
    async ping() { await signedSpot('/api/v3/account'); },
    async getBalances(): Promise<Balance[]> {
      const [spotAccount, futuresAssets] = await Promise.all([
        signedSpot('/api/v3/account'),
        signedFutures('/api/v1/private/account/assets'),
      ]);
      const spotBalances = (spotAccount.balances ?? []).map((b: any) => ({
        asset: String(b.asset), free: num(b.free), locked: num(b.locked),
      }));
      const futureBalances = (Array.isArray(futuresAssets) ? futuresAssets : []).map((b: any) => ({
        asset: String(b.currency) + ' Futures',
        free: num(b.availableBalance), locked: num(b.frozenBalance) + num(b.positionMargin),
      }));
      return [...spotBalances, ...futureBalances]
        .map(b => ({ ...b, total: b.free + b.locked })).filter(b => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const [spotTickers, futuresTickers] = await Promise.all([
        pubSpot('/api/v3/ticker/price'),
        pubFutures('/api/v1/contract/ticker'),
      ]);
      const spotRows = (spotTickers as any[]).map(t => ({ symbol: String(t.symbol), price: num(t.price) }));
      const futureRows = (Array.isArray(futuresTickers) ? futuresTickers : [futuresTickers])
        .filter(Boolean).map((t: any) => ({ symbol: String(t.symbol), price: num(t.lastPrice) }));
      const all = [...spotRows, ...futureRows];
      return symbols?.length ? all.filter(t => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> {
      const r = await signedFutures('/api/v1/private/position/open_positions');
      return (Array.isArray(r) ? r : []).filter((p: any) => num(p.holdVol) > 0).map(mapFuturePosition);
    },
    async getOpenOrders(symbol?: string): Promise<Order[]> {
      if (!symbol) throw new CexError('UNSUPPORTED', 'mexc', 'MEXC requiere symbol para consultar órdenes abiertas');
      const r = await signedSpot('/api/v3/openOrders', { symbol });
      return (r as any[]).map(mapOrder);
    },
    async placeSpotOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
      if (!/^[A-Z0-9]{3,30}$/.test(input.symbol) || !Number.isFinite(input.quantity) || input.quantity <= 0)
        throw new CexError('UNSUPPORTED', 'mexc', 'Símbolo o cantidad inválidos');
      if (input.type === 'limit' && (!Number.isFinite(input.price) || Number(input.price) <= 0))
        throw new CexError('UNSUPPORTED', 'mexc', 'Precio LIMIT inválido');
      const params: Record<string,string|number> = {symbol:input.symbol,side:input.side.toUpperCase(),type:input.type.toUpperCase(),quantity:input.quantity,newClientOrderId:input.clientOrderId};
      if(input.type==='limit') params.price=Number(input.price);
      const r=await signedSpot('/api/v3/order',params,'POST');
      return {orderId:String(r.orderId),symbol:String(r.symbol),side:input.side,type:String(r.type),status:'accepted',price:Number(r.price)||input.price,quantity:Number(r.origQty)||input.quantity,clientOrderId:String(r.clientOrderId??input.clientOrderId)};
    },
    async cancelSpotOrder(symbol:string,orderId:string):Promise<unknown> {
      if(!/^[A-Z0-9]{3,30}$/.test(symbol)||!orderId.trim()) throw new CexError('UNSUPPORTED','mexc','Símbolo u orderId inválidos');
      return signedSpot('/api/v3/order',{symbol,orderId},'DELETE');
    },
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(input.contractType==='delivery') throw new CexError('UNSUPPORTED','mexc','MEXC API integrado para contratos perpetuos; delivery no está habilitado');
      if(!/^[A-Z0-9_]{3,40}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isInteger(input.leverage)||input.leverage<1||input.leverage>200) throw new CexError('UNSUPPORTED','mexc','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','mexc','Precio LIMIT inválido');
      const opening=(input.positionSide==='long'&&input.side==='buy')||(input.positionSide==='short'&&input.side==='sell');
      const closing=(input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy');
      if(input.reduceOnly&&!closing) throw new CexError('UNSUPPORTED','mexc','Reduce-only debe cerrar la dirección indicada');
      if(input.reduceOnly&&(input.takeProfit||input.stopLoss)) throw new CexError('UNSUPPORTED','mexc','TP/SL se configuran en una operación separada después de verificar la posición abierta.');
      if(!input.reduceOnly&&!opening) throw new CexError('UNSUPPORTED','mexc','La dirección no coincide con la posición que se desea abrir');
      const body:Record<string,string|number>={symbol:input.symbol,price:input.type==='market'?0:Number(input.price??0),vol:input.quantity,
        leverage:input.leverage,side:input.reduceOnly?(input.positionSide==='long'?4:2):(input.positionSide==='long'?1:3),
        type:input.type==='market'?5:1,openType:input.marginMode==='isolated'?1:2,positionMode:input.positionMode==='hedge'?1:2,externalOid:input.clientOrderId};
      if(input.takeProfit) body.takeProfitPrice=input.takeProfit;
      if(input.stopLoss) body.stopLossPrice=input.stopLoss;
      const r=await signedFutures('/api/v1/private/order/create',body,'POST');
      return {orderId:String(r.orderId??r.orderIdStr??''),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{
      const r=await signedFutures('/api/v1/private/order/cancel',{orderIds:[orderId] as any},'POST');
      const item=Array.isArray(r)?r[0]:r;if(item?.errorCode&&Number(item.errorCode)!==0) throw new CexError('EXCHANGE','mexc','MEXC no pudo cancelar la orden de contrato: '+String(item.errorMsg??item.errorCode));return r;
    },
    async getOrderHistory(q = {}): Promise<Order[]> {
      if (!q.symbol) throw new CexError('UNSUPPORTED', 'mexc', 'MEXC requiere symbol para consultar el historial');
      const r = await signedSpot('/api/v3/allOrders', { symbol: q.symbol, limit: q.limit ?? 100 });
      return (r as any[]).map(mapOrder);
    },
  };
  return adapter;
};
