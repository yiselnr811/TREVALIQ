export type ExchangeId = 'binance' | 'bybit' | 'okx' | 'kucoin' | 'mexc' | 'weex';

export interface Credentials {
  apiKey: string;
  apiSecret: string;
  passphrase?: string; // OKX, KuCoin y WEEX
}

export interface AdapterOptions {
  sandbox?: boolean;
}

export interface PermissionReport {
  canRead: boolean;
  canTrade: boolean;
  canWithdraw: boolean;
  canTransfer: boolean;
  /** true solo si el exchange permite verificar todos los permisos relevantes. */
  verified: boolean;
  raw: string[];
}

export interface Capabilities {
  balances: boolean;
  prices: boolean;
  positions: boolean;
  orders: boolean;
  permissionIntrospection: boolean;
  sandbox: boolean;
  passphraseRequired: boolean;
}

export interface Balance { asset: string; free: number; locked: number; total: number }
export interface Ticker { symbol: string; price: number }
export interface Position {
  symbol: string; side: 'long' | 'short' | 'net'; size: number;
  entryPrice: number; unrealizedPnl?: number; leverage?: number;
}
export interface Order {
  id: string; symbol: string; side: 'buy' | 'sell'; type: string; status: string;
  price: number; qty: number; filledQty: number; time: number;
}
export interface HistoryQuery { symbol?: string; limit?: number }

export interface PlaceOrderInput {
  symbol: string; side: 'buy' | 'sell'; type: 'market' | 'limit';
  quantity: number; price?: number; clientOrderId: string;
}
export interface PlaceOrderResult { orderId: string; symbol: string; side: 'buy' | 'sell'; type: string; status: string; price?: number; quantity: number; clientOrderId?: string; }
export interface PlaceContractOrderInput {
  symbol: string; side: 'buy'|'sell'; positionSide: 'long'|'short';
  type: 'market'|'limit'; quantity: number; price?: number;
  leverage: number; marginMode: 'isolated'|'cross'; reduceOnly?: boolean;
  takeProfit?: number; stopLoss?: number; clientOrderId: string;
  contractType?: 'perpetual'|'delivery'; positionMode?: 'one-way'|'hedge';
}

/** Interfaz común de adaptadores CEX; trading habilitado solo donde el adapter lo implemente. */
export interface ExchangeAdapter {
  readonly id: ExchangeId;
  readonly capabilities: Capabilities;
  getPermissions(): Promise<PermissionReport>;
  ping(): Promise<void>;
  getBalances(): Promise<Balance[]>;
  getPrices(symbols?: string[]): Promise<Ticker[]>;
  getPositions(): Promise<Position[]>;
  getOpenOrders(symbol?: string): Promise<Order[]>;
  getOrderHistory(q?: HistoryQuery): Promise<Order[]>;
  placeSpotOrder?(input: PlaceOrderInput): Promise<PlaceOrderResult>;
  cancelSpotOrder?(symbol: string, orderId: string): Promise<unknown>;
  placeContractOrder?(input: PlaceContractOrderInput): Promise<PlaceOrderResult>;
  cancelContractOrder?(symbol: string, orderId: string): Promise<unknown>;
  setContractLeverage?(symbol: string, leverage: number, marginMode: 'isolated'|'cross'): Promise<unknown>;
  getContractOpenOrders?(symbol?: string): Promise<Order[]>;
}

export type AdapterFactory = (
  creds: Credentials, opts?: AdapterOptions, http?: import('./http.ts').HttpClient,
) => ExchangeAdapter;
