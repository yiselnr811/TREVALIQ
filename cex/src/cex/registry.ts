import { createBinance } from './adapters/binance.ts';
import { createBybit } from './adapters/bybit.ts';
import { createKucoin } from './adapters/kucoin.ts';
import { createOkx } from './adapters/okx.ts';
import type { AdapterFactory, ExchangeId } from './types.ts';

export const REGISTRY: Record<ExchangeId, AdapterFactory> = {
  binance: createBinance, bybit: createBybit, okx: createOkx, kucoin: createKucoin,
};
