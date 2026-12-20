import { createHmac } from 'node:crypto';
import { CexError } from '../errors';
import { HttpClient, RateLimiter, num } from '../http';
import type { AdapterFactory, Balance, ExchangeAdapter, Order, PermissionReport, Position, Ticker, PlaceOrderInput, PlaceOrderResult, PlaceContractOrderInput } from '../types';

export const weexSign = (secret: string, timestamp: string, method: string, requestPath: string, body = '') =>
  createHmac('sha256', secret)
    .update(timestamp + method.toUpperCase() + requestPath + body)
    .digest('base64');

const mapPosition = (p: any): Position => ({
  symbol: String(p.symbol), side: String(p.side).toUpperCase() === 'LONG' ? 'long' : 'short',
  size: num(p.size), entryPrice: num(p.openValue) / Math.max(num(p.size), Number.EPSILON),
  unrealizedPnl: num(p.unrealizePnl), leverage: num(p.leverage),
});

/** WEEX Spot y Perpetuos: lectura, envío y cancelación donde los endpoints están implementados. */
export const createWeex: AdapterFactory = (creds, _opts = {}, http) => {
  if (!creds.passphrase) throw new CexError('AUTH', 'weex', 'WEEX requiere API Passphrase');
  const spot = http ?? new HttpClient({
    exchange: 'weex', baseUrl: 'https://api-spot.weex.com', limiter: new RateLimiter(4, 4),
  });
  const futures = new HttpClient({
    exchange: 'weex', baseUrl: 'https://api-contract.weex.com', limiter: new RateLimiter(4, 4),
  });

  async function request(client: HttpClient, path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: Record<string, unknown>) {
    const ts = String(Date.now()); const bodyText = body ? JSON.stringify(body) : '';
    const signature = weexSign(creds.apiSecret, ts, method, path, bodyText);
    const headers = { 'ACCESS-KEY': creds.apiKey, 'ACCESS-SIGN': signature, 'ACCESS-PASSPHRASE': creds.passphrase!, 'ACCESS-TIMESTAMP': ts, 'Content-Type': 'application/json' };
    const response = method === 'POST' ? await client.postOnce(path, headers, body) : method === 'DELETE' ? await client.delete(path, headers) : await client.get(path, headers);
    const json = response.json;
    if (json?.code !== undefined && ![0, '0', '00000', 200, '200'].includes(json.code)) { const c=String(json.code); if (/auth|sign|key|passphrase|timestamp/i.test(String(json.msg ?? c))) throw new CexError('AUTH','weex','Credenciales, firma o reloj WEEX inválidos'); if (/limit|too many/i.test(String(json.msg ?? c))) throw new CexError('RATE_LIMIT','weex','Límite de frecuencia WEEX'); throw new CexError('EXCHANGE','weex','WEEX rechazó la consulta'); }
    return json?.data ?? json;
  }

  const adapter: ExchangeAdapter = {
    id: 'weex',
    capabilities: {
      balances: true, prices: true, positions: true, orders: true,
      permissionIntrospection: false, sandbox: false, passphraseRequired: true,
    },
    async getPermissions(): Promise<PermissionReport> {
      const spotAccount = await request(spot, '/api/v3/account');
      const raw: string[] = Array.isArray(spotAccount?.permissions)
        ? spotAccount.permissions.map(String) : [];
      return {
        canRead: true,
        canTrade: raw.some(p => /TRADING/i.test(p)),
        canWithdraw: raw.some(p => /WITHDRAW/i.test(p)),
        canTransfer: raw.some(p => /TRANSFER/i.test(p)),
        // WEEX no confirma en estas respuestas todos los permisos de Futures y transferencias.
        verified: false,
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
    async placeContractOrder(input:PlaceContractOrderInput):Promise<PlaceOrderResult>{
      if(input.contractType==='delivery') throw new CexError('UNSUPPORTED','weex','WEEX integrado para perpetuos; delivery no está habilitado');
      if(!/^[A-Z0-9]{3,40}$/.test(input.symbol)||!Number.isFinite(input.quantity)||input.quantity<=0||!Number.isInteger(input.leverage)||input.leverage<1||input.leverage>400) throw new CexError('UNSUPPORTED','weex','Parámetros de contrato inválidos');
      if(input.type==='limit'&&(!Number.isFinite(input.price)||Number(input.price)<=0)) throw new CexError('UNSUPPORTED','weex','Precio LIMIT inválido');
      const opening=(input.positionSide==='long'&&input.side==='buy')||(input.positionSide==='short'&&input.side==='sell');
      const closing=(input.positionSide==='long'&&input.side==='sell')||(input.positionSide==='short'&&input.side==='buy');
      if(input.reduceOnly&&!closing) throw new CexError('UNSUPPORTED','weex','Reduce-only debe cerrar la dirección indicada');
      if(!input.reduceOnly&&!opening) throw new CexError('UNSUPPORTED','weex','La dirección no coincide con la posición que se desea abrir');
      const body:Record<string,unknown>={symbol:input.symbol,side:input.side.toUpperCase(),positionSide:input.positionSide.toUpperCase(),type:input.type.toUpperCase(),quantity:String(input.quantity),newClientOrderId:input.clientOrderId,reduceOnly:!!input.reduceOnly,timeInForce:'GTC'};
      if(input.type==='limit') body.price=String(input.price);
      if(input.takeProfit) body.tpTriggerPrice=String(input.takeProfit);
      if(input.stopLoss) body.slTriggerPrice=String(input.stopLoss);
      const r=await request(futures,'/capi/v3/order','POST',body);
      if(r?.success===false) throw new CexError('EXCHANGE','weex','WEEX rechazó la orden: '+String(r.errorMessage??r.errorCode??'error'));
      return {orderId:String(r.orderId??''),symbol:input.symbol,side:input.side,type:input.type,status:'accepted',price:input.price,quantity:input.quantity,clientOrderId:input.clientOrderId};
    },
    async cancelContractOrder(symbol:string,orderId:string):Promise<unknown>{
      const path='/capi/v3/order?symbol='+encodeURIComponent(symbol)+'&orderId='+encodeURIComponent(orderId);
      const r=await request(futures,path,'DELETE');
      if(r?.success===false) throw new CexError('EXCHANGE','weex','WEEX rechazó la cancelación: '+String(r.errorMessage??r.errorCode??'error'));
      return r;
    },
    async setContractLeverage(symbol:string,leverage:number,marginMode:'isolated'|'cross'):Promise<unknown>{
      if(!Number.isInteger(leverage)||leverage<1||leverage>400) throw new CexError('UNSUPPORTED','weex','Apalancamiento fuera de rango');
      const body:Record<string,unknown>={symbol,marginType:marginMode==='isolated'?'ISOLATED':'CROSSED'};
      if(marginMode==='cross') body.crossLeverage=String(leverage);
      else {body.isolatedLongLeverage=String(leverage);body.isolatedShortLeverage=String(leverage);}
      return request(futures,'/capi/v3/account/leverage','POST',body);
    },    async placeSpotOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
      if (!/^[A-Z0-9]{3,30}$/.test(input.symbol) || !Number.isFinite(input.quantity) || input.quantity <= 0) throw new CexError('UNSUPPORTED','weex','Símbolo o cantidad inválidos');
      if (input.type === 'limit' && (!Number.isFinite(input.price) || Number(input.price) <= 0)) throw new CexError('UNSUPPORTED','weex','Precio LIMIT inválido');
      const body: Record<string, unknown> = { symbol: input.symbol, side: input.side.toUpperCase(), type: input.type.toUpperCase(), quantity: String(input.quantity), newClientOrderId: input.clientOrderId };
      if (input.type === 'limit') { body.timeInForce = 'GTC'; body.price = String(input.price); }
      const r = await request(spot, '/api/v3/order', 'POST', body);
      return { orderId: String(r.orderId), symbol: String(r.symbol ?? input.symbol), side: input.side, type: input.type.toUpperCase(), status: 'accepted', price: Number(r.price) || input.price, quantity: Number(r.origQty) || input.quantity, clientOrderId: String(r.clientOrderId ?? input.clientOrderId) };
    },
    async cancelSpotOrder(symbol: string, orderId: string): Promise<unknown> {
      if (!/^[A-Z0-9]{3,30}$/.test(symbol) || !orderId.trim()) throw new CexError('UNSUPPORTED','weex','Símbolo u orderId inválidos');
      const path = '/api/v3/order?symbol=' + encodeURIComponent(symbol) + '&orderId=' + encodeURIComponent(orderId);
      return request(spot, path, 'DELETE');
    },
  };
  return adapter;
};
