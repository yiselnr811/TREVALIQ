import { createBinance } from './adapters/binance';
import { createBybit } from './adapters/bybit';
import { createKucoin } from './adapters/kucoin';
import { createOkx } from './adapters/okx';
import type { AdapterFactory, ExchangeId } from './types';

export const REGISTRY: Record<ExchangeId, AdapterFactory> = {
  binance: createBinance, bybit: createBybit, okx: createOkx, kucoin: createKucoin,
};
