import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

export const binanceSign = (secret: string, query: string) =>
  createHmac('sha256', secret).update(query).digest('hex');

const mapOrder = (o: any): Order => ({
  id: String(o.orderId), symbol: o.symbol, side: String(o.side).toLowerCase() as any,
  type: o.type, status: o.status, price: num(o.price), qty: num(o.origQty),
  filledQty: num(o.executedQty), time: o.time ?? o.transactTime ?? 0,
});

export const createBinance: AdapterFactory = (creds, opts = {}, http) => {
  const base = opts.sandbox ? 'https://testnet.binance.vision' : 'https://api.binance.com';
  const client = http ?? new HttpClient({ exchange: 'binance', baseUrl: base, limiter: new RateLimiter(10, 20) });

  async function signedRequest(method: 'GET'|'POST'|'DELETE', path: string, params: Record<string, string | number> = {}) {
    const q = new URLSearchParams(Object.entries({ ...params, recvWindow: 5000, timestamp: Date.now() })
      .map(([k, v]) => [k, String(v)])).toString();
    const signedPath = `${path}?${q}&signature=${binanceSign(creds.apiSecret, q)}`;
    const headers = { 'X-MBX-APIKEY': creds.apiKey };
    const response = method === 'POST' ? await client.postOnce(signedPath, headers)
      : method === 'DELETE' ? await client.delete(signedPath, headers) : await client.get(signedPath, headers);
    return check(response.json);
  }
  async function signed(path: string, params: Record<string, string | number> = {}) {
    return signedRequest('GET', path, params);
  }
  const futuresBase=opts.sandbox?'https://testnet.binancefuture.com':'https://fapi.binance.com';
  const futuresClient=new HttpClient({exchange:'binance',baseUrl:futuresBase,limiter:new RateLimiter(8,10)});
  async function futuresSigned(method:'GET'|'POST'|'DELETE',path:string,params:Record<string,string|number>={}){
    const q=new URLSearchParams(Object.entries({...params,recvWindow:5000,timestamp:Date.now()}).map(([k,v])=>[k,String(v)])).toString();
    const response=method==='POST'?await futuresClient.postOnce(path+'?'+q+'&signature='+binanceSign(creds.apiSecret,q),{'X-MBX-APIKEY':creds.apiKey})
      :method==='DELETE'?await futuresClient.delete(path+'?'+q+'&signature='+binanceSign(creds.apiSecret,q),{'X-MBX-APIKEY':creds.apiKey})
      :await futuresClient.get(path+'?'+q+'&signature='+binanceSign(creds.apiSecret,q),{'X-MBX-APIKEY':creds.apiKey});
    return check(response.json);
  }
  async function pub(path: string) { return check((await client.get(path)).json); }

  function check(j: any) {
    if (j && typeof j.code === 'number' && j.code < 0) {
      const c = j.code;
      if (c === -2014 || c === -2015 && /api-key format|invalid api-key/i.test(j.msg) || c === -1022 || c === -2008)
        throw new CexError('AUTH', 'binance', 'API Key o Secret inválidos');
      if (c === -2015) throw new CexError('PERMISSION', 'binance', 'Permiso de lectura o IP no autorizada');
      if (c === -1003 || c === -1015) throw new CexError('RATE_LIMIT', 'binance', 'Límite de frecuencia');
      if (c === -1021) throw new CexError('EXCHANGE', 'binance', 'Desfase de reloj (timestamp)');
      throw new CexError('EXCHANGE', 'binance', `Error ${c}`);
    }
    return j;
  }

  const a: ExchangeAdapter = {
    id: 'binance',
    capabilities: { balances: true, prices: true, positions: true, orders: true,
      permissionIntrospection: !opts.sandbox, sandbox: true, passphraseRequired: false },

    async getPermissions(): Promise<PermissionReport> {
      if (!opts.sandbox) {
        const r = await signed('/sapi/v1/account/apiRestrictions');
        const canTrade = !!(r.enableSpotAndMarginTrading || r.enableMargin || r.enableFutures || r.enableVanillaOptions);
        return { canRead: !!r.enableReading, canTrade, canWithdraw: !!r.enableWithdrawals,
          canTransfer: !!(r.enableInternalTransfer || r.permitsUniversalTransfer), verified: true,
          raw: Object.keys(r).filter(k => r[k] === true) };
      }
      const r = await signed('/api/v3/account'); // testnet no expone apiRestrictions
      return { canRead: true, canTrade: !!r.canTrade, canWithdraw: !!r.canWithdraw, canTransfer: false,
        verified: false, raw: r.permissions ?? [] };
    },
    async ping() { await signed('/api/v3/account', { omitZeroBalances: 'true' }); },
    async getBalances(): Promise<Balance[]> {
      const r = await signed('/api/v3/account', { omitZeroBalances: 'true' });
      return (r.balances ?? []).map((b: any) => ({ asset: b.asset, free: num(b.free), locked: num(b.locked),
        total: num(b.free) + num(b.locked) })).filter((b: Balance) => b.total > 0);
    },
    async getPrices(symbols?: string[]): Promise<Ticker[]> {
      const r = await pub('/api/v3/ticker/price');
      const all = (r as any[]).map(t => ({ symbol: t.symbol, price: num(t.price) }));
      return symbols?.length ? all.filter(t => symbols.includes(t.symbol)) : all;
    },
    async getPositions(): Promise<Position[]> { return (await futuresSigned('GET','/fapi/v2/positionRisk')).filter((p:any)=>num(p.positionAmt)!==0).map((p:any)=>({symbol:p.symbol,side:num(p.positionAmt)>0?'long':'short',size:Math.abs(num(p.positionAmt)),entryPrice:num(p.entryPrice),unrealizedPnl:num(p.unRealizedProfit),leverage:num(p.leverage)})); },
    async getOpenOrders(symbol?: string) {
      return (await signed('/api/v3/openOrders', symbol ? { symbol } : {})).map(mapOrder);
    },
    async placeSpotOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
      if (!/^[A-Z0-9]{3,30}$/.test(input.symbol) || !Number.isFinite(input.quantity) || input.quantity <= 0)
        throw new CexError('UNSUPPORTED','binance','Símbolo o cantidad inválidos');
      if (input.type === 'limit' && (!Number.isFinite(input.price) || Number(input.price) <= 0))
        throw new CexError('UNSUPPORTED','binance','Precio LIMIT inválido');
      const p: Record<string,string|number> = {symbol:input.symbol,side:input.side.toUpperCase(),type:input.type.toUpperCase(),quantity:input.quantity,newClientOrderId:input.clientOrderId};
      if(input.type==='limit'){p.price=Number(input.price);p.timeInForce='GTC';}
      const r=await signedRequest('POST','/api/v3/order',p);
      return {orderId:String(r.orderId),symbol:String(r.symbol),side:input.side,type:String(r.type),status:String(r.status),price:num(r.price)||input.price,quantity:num(r.origQty)||input.quantity,clientOrderId:String(r.clientOrderId??input.clientOrderId)};
    },
    async cancelSpotOrder(symbol:string,orderId:string):Promise<unknown> {
      if(!/^[A-Z0-9]{3,30}$/.test(symbol)||!orderId.trim()) throw new CexError('UNSUPPORTED','binance','Símbolo u orderId inválidos');
      return signedRequest('DELETE','/api/v3/order',{symbol,orderId});
    },
    async getContractOpenOrders(symbol?:string):Promise<Order[]>{return (await futuresSigned('GET','/fapi/v1/openOrders',symbol?{symbol}:{})).map(mapOrder);},
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(input.contractType==='delivery') throw new CexError('UNSUPPORTED','binance','Esta integración habilita USD-M perpetuos; COIN-M y delivery requieren adaptador separado');
      if(!/^[A-Z0-9]{3,30}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isInteger(input.leverage)||input.leverage<1||input.leverage>125) throw new CexError('UNSUPPORTED','binance','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','binance','Precio LIMIT inválido');
      if(input.takeProfit||input.stopLoss) throw new CexError('UNSUPPORTED','binance','TP/SL condicionales se habilitarán tras integrar y probar el endpoint Algo de USD-M; no se ignorarán silenciosamente.');
      if(input.reduceOnly&&!((input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy'))) throw new CexError('UNSUPPORTED','binance','Reduce-only debe cerrar la dirección indicada');
      const p:Record<string,string|number>={symbol:input.symbol,side:input.side.toUpperCase(),type:input.type.toUpperCase(),quantity:input.quantity,newClientOrderId:input.clientOrderId,positionSide:input.positionMode==='hedge'?(input.positionSide==='long'?'LONG':'SHORT'):'BOTH'};
      if(input.type==='limit'){p.price=Number(input.price);p.timeInForce='GTC';}
      if(input.reduceOnly&&input.positionMode!=='hedge') p.reduceOnly='true';
      const r=await futuresSigned('POST','/fapi/v1/order',p);
      return {orderId:String(r.orderId),symbol:String(r.symbol),side:input.side,type:String(r.type),status:String(r.status),price:num(r.price)||input.price,quantity:num(r.origQty)||input.quantity,clientOrderId:String(r.clientOrderId??input.clientOrderId)};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{return futuresSigned('DELETE','/fapi/v1/order',{symbol,orderId});},
    async setContractLeverage(symbol:string,leverage:number,marginMode:'isolated'|'cross'):Promise<unknown>{
      if(!Number.isInteger(leverage)||leverage<1||leverage>125) throw new CexError('UNSUPPORTED','binance','Apalancamiento fuera de rango');
      try{await futuresSigned('POST','/fapi/v1/marginType',{symbol,marginType:marginMode==='isolated'?'ISOLATED':'CROSSED'});}catch(e:any){if(!/No need to change margin type| -4046/.test(String(e?.message))) throw e;}
      return futuresSigned('POST','/fapi/v1/leverage',{symbol,leverage});
    },
    async getOrderHistory(q = {}) {
      if (!q.symbol) throw new CexError('UNSUPPORTED', 'binance', 'Binance requiere symbol para el historial');
      return (await signed('/api/v3/allOrders', { symbol: q.symbol, limit: q.limit ?? 100 })).map(mapOrder);
    },
  };
  return a;
};
