import { createBinance } from './adapters/binance';
import { createBybit } from './adapters/bybit';
import { createKucoin } from './adapters/kucoin';
import { createOkx } from './adapters/okx';
import { createMexc } from './adapters/mexc';
import { createWeex } from './adapters/weex';
import type { AdapterFactory, ExchangeId } from './types';

export const REGISTRY: Record<ExchangeId, AdapterFactory> = {
  binance: createBinance,
  bybit: createBybit,
  okx: createOkx,
  kucoin: createKucoin,
  mexc: createMexc,
  weex: createWeex,
};
