import { getChainConfig } from '../chains.ts';
import type { ChainAdapter, ChainId, Network } from '../types.ts';
import { createEvmAdapter, type EvmOptions } from './evm.ts';
import { createSolanaAdapter } from './solana.ts';

export function createAdapter(chain: ChainId, network: Network = 'mainnet', opts: EvmOptions = {}): ChainAdapter {
  const cfg = getChainConfig(chain, network);
  return cfg.kind === 'solana' ? createSolanaAdapter(cfg, opts) : createEvmAdapter(cfg, opts);
}
