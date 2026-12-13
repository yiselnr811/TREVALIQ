import type { ChainId, Network } from './types';

export interface ChainConfig {
  chain: ChainId; network: Network; kind: 'evm' | 'solana';
  chainId?: number;              // EVM
  nativeSymbol: string; nativeDecimals: number;
  nativePriceId: string;         // id DefiLlama (coingecko:xxx); vacío en testnet (sin valor)
  llamaChain: string;            // prefijo DefiLlama para tokens
  /** Endpoints por defecto SOLO para desarrollo. En producción: variable TREVALIQ_RPC_<CHAIN>[_TESTNET] (lista separada por comas). */
  defaultRpcs: string[];
  /** Máximo de bloques por eth_getLogs que toleramos (conservador: los RPC públicos suelen limitar). */
  logChunk?: number;
}

export const CHAINS: ChainConfig[] = [
  { chain: 'ethereum', network: 'mainnet', kind: 'evm', chainId: 1, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'ethereum', defaultRpcs: ['https://ethereum-rpc.publicnode.com'], logChunk: 1000 },
  { chain: 'bsc', network: 'mainnet', kind: 'evm', chainId: 56, nativeSymbol: 'BNB', nativeDecimals: 18, nativePriceId: 'coingecko:binancecoin', llamaChain: 'bsc', defaultRpcs: ['https://bsc-dataseed.binance.org'], logChunk: 1000 },
  { chain: 'arbitrum', network: 'mainnet', kind: 'evm', chainId: 42161, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'arbitrum', defaultRpcs: ['https://arb1.arbitrum.io/rpc'], logChunk: 1000 },
  { chain: 'base', network: 'mainnet', kind: 'evm', chainId: 8453, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'base', defaultRpcs: ['https://mainnet.base.org'], logChunk: 1000 },
  { chain: 'optimism', network: 'mainnet', kind: 'evm', chainId: 10, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'optimism', defaultRpcs: ['https://optimism-rpc.publicnode.com'], logChunk: 1000 },
  { chain: 'polygon', network: 'mainnet', kind: 'evm', chainId: 137, nativeSymbol: 'POL', nativeDecimals: 18, nativePriceId: 'coingecko:matic-network', llamaChain: 'polygon', defaultRpcs: ['https://polygon-bor-rpc.publicnode.com'], logChunk: 1000 },
  { chain: 'avalanche', network: 'mainnet', kind: 'evm', chainId: 43114, nativeSymbol: 'AVAX', nativeDecimals: 18, nativePriceId: 'coingecko:avalanche-2', llamaChain: 'avax', defaultRpcs: ['https://avalanche-c-chain-rpc.publicnode.com'], logChunk: 1000 },
  { chain: 'zksync', network: 'mainnet', kind: 'evm', chainId: 324, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'era', defaultRpcs: ['https://mainnet.era.zksync.io'], logChunk: 1000 },
  { chain: 'linea', network: 'mainnet', kind: 'evm', chainId: 59144, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: 'coingecko:ethereum', llamaChain: 'linea', defaultRpcs: ['https://rpc.linea.build'], logChunk: 1000 },
  { chain: 'solana', network: 'mainnet', kind: 'solana', nativeSymbol: 'SOL', nativeDecimals: 9, nativePriceId: 'coingecko:solana', llamaChain: 'solana', defaultRpcs: ['https://api.mainnet-beta.solana.com'] },
  { chain: 'optimism', network: 'testnet', kind: 'evm', chainId: 11155420, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'optimism', defaultRpcs: ['https://sepolia.optimism.io'], logChunk: 1000 },
  { chain: 'polygon', network: 'testnet', kind: 'evm', chainId: 80002, nativeSymbol: 'POL', nativeDecimals: 18, nativePriceId: '', llamaChain: 'polygon', defaultRpcs: ['https://rpc-amoy.polygon.technology'], logChunk: 1000 },
  { chain: 'avalanche', network: 'testnet', kind: 'evm', chainId: 43113, nativeSymbol: 'AVAX', nativeDecimals: 18, nativePriceId: '', llamaChain: 'avax', defaultRpcs: ['https://api.avax-test.network/ext/bc/C/rpc'], logChunk: 1000 },
  { chain: 'zksync', network: 'testnet', kind: 'evm', chainId: 300, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'era', defaultRpcs: ['https://sepolia.era.zksync.dev'], logChunk: 1000 },
  { chain: 'linea', network: 'testnet', kind: 'evm', chainId: 59141, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'linea', defaultRpcs: ['https://rpc.sepolia.linea.build'], logChunk: 1000 },
  // Redes de prueba (sin valor de mercado: no se consultan precios)
  { chain: 'ethereum', network: 'testnet', kind: 'evm', chainId: 11155111, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'ethereum', defaultRpcs: ['https://ethereum-sepolia-rpc.publicnode.com'], logChunk: 1000 },
  { chain: 'bsc', network: 'testnet', kind: 'evm', chainId: 97, nativeSymbol: 'tBNB', nativeDecimals: 18, nativePriceId: '', llamaChain: 'bsc', defaultRpcs: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'], logChunk: 1000 },
  { chain: 'arbitrum', network: 'testnet', kind: 'evm', chainId: 421614, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'arbitrum', defaultRpcs: ['https://sepolia-rollup.arbitrum.io/rpc'], logChunk: 1000 },
  { chain: 'base', network: 'testnet', kind: 'evm', chainId: 84532, nativeSymbol: 'ETH', nativeDecimals: 18, nativePriceId: '', llamaChain: 'base', defaultRpcs: ['https://sepolia.base.org'], logChunk: 1000 },
  { chain: 'solana', network: 'testnet', kind: 'solana', nativeSymbol: 'SOL', nativeDecimals: 9, nativePriceId: '', llamaChain: 'solana', defaultRpcs: ['https://api.devnet.solana.com'] },
];

export const getChainConfig = (chain: ChainId, network: Network = 'mainnet') => {
  const c = CHAINS.find(x => x.chain === chain && x.network === network);
  if (!c) throw new Error(`Red no soportada: ${chain}/${network}`);
  return c;
};

/** Lee endpoints privados de entorno: TREVALIQ_RPC_ETHEREUM, TREVALIQ_RPC_SOLANA_TESTNET, ... */
export function endpointsFor(c: ChainConfig, env: Record<string, string | undefined> = process.env): string[] {
  const key = `TREVALIQ_RPC_${c.chain.toUpperCase()}${c.network === 'testnet' ? '_TESTNET' : ''}`;
  const fromEnv = (env[key] ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return fromEnv.length ? [...fromEnv, ...c.defaultRpcs] : c.defaultRpcs;
}
