export type ChainId = 'ethereum' | 'bsc' | 'arbitrum' | 'base' | 'solana' | 'optimism' | 'polygon' | 'avalanche' | 'zksync' | 'linea';
export type Network = 'mainnet' | 'testnet';

export interface AssetRef {
  chain: ChainId;
  kind: 'native' | 'token';
  address?: string;   // contrato (EVM) o mint (Solana)
  symbol: string;
  decimals: number;
}
export interface NormBalance {
  chain: ChainId; owner: string; asset: AssetRef;
  raw: string; amount: number; priceUsd?: number; valueUsd?: number; at: number;
}
export interface NormTx {
  chain: ChainId; hash: string; owner: string; from?: string; to?: string; asset: AssetRef;
  amount: number; direction: 'in' | 'out' | 'self' | 'other';
  kind: 'native' | 'token_transfer';
  status: 'success' | 'failed' | 'unknown'; block?: number; time?: number;
}
export interface NormPrice { id: string; usd: number; symbol?: string; ts: number; confidence?: number }

export interface ContractEvent {
  chain: ChainId; contract: string; txHash: string; block: number; logIndex: number;
  name: 'Transfer' | 'Approval' | 'Unknown'; args?: Record<string, string>; topic0: string;
}
export interface TokenRef { address: string; symbol?: string; decimals?: number }

export type AlertType =
  | 'balance_change' | 'new_token' | 'large_movement'
  | 'contract_activity' | 'rpc_down' | 'rpc_recovered';
export interface AlertEvent {
  type: AlertType; severity: 'info' | 'warning' | 'critical';
  chain: ChainId; address: string; message: string; data: Record<string, unknown>; at: number;
}

export interface TransfersPage { txs: NormTx[]; cursor: string; truncated: boolean }

/** Interfaz común. Solo lectura: no existe ningún método de firma ni de envío. */
export interface ChainAdapter {
  readonly chain: ChainId;
  readonly network: Network;
  validateAddress(input: string): string; // devuelve la forma normalizada
  ping(): Promise<{ latencyMs: number; head: number }>;
  getNativeBalance(owner: string): Promise<NormBalance>;
  getTokenBalances(owner: string, watch?: TokenRef[]): Promise<{ balances: NormBalance[]; skipped: string[] }>;
  /** `cursor`: bloque (EVM) o firma (Solana) desde donde continuar; vacío = ventana reciente. */
  getTransfers(owner: string, cursor?: string): Promise<TransfersPage>;
  getContractEvents?(contract: string, fromBlock: number, toBlock?: number): Promise<{ events: ContractEvent[]; cursor: string }>;
  health(): { host: string; failures: number; cooling: boolean }[];
}
