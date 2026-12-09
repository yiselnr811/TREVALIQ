import { getChainConfig } from '../chains';
import type { ChainAdapter, ChainId, Network } from '../types';
import { createEvmAdapter, type EvmOptions } from './evm';
import { createSolanaAdapter } from './solana';

export function createAdapter(chain: ChainId, network: Network = 'mainnet', opts: EvmOptions = {}): ChainAdapter {
  const cfg = getChainConfig(chain, network);
  return cfg.kind === 'solana' ? createSolanaAdapter(cfg, opts) : createEvmAdapter(cfg, opts);
}
