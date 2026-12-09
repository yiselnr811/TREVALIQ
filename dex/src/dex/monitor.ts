import type { AlertEvent, ChainId, NormBalance, NormTx } from './types.ts';

export interface MonitorConfig {
  minChangePct: number;   // cambio relativo mínimo para alertar (%)
  dustUsd: number;        // por debajo de este valor (si se conoce) se ignora
  largeMoveUsd: number;   // umbral de "movimiento importante"
}
export const DEFAULT_MONITOR: MonitorConfig = { minChangePct: 1, dustUsd: 1, largeMoveUsd: 10_000 };

export interface SnapEntry { amount: number; symbol: string; priceUsd?: number }
export type Snapshot = Record<string, SnapEntry>;

export const assetKey = (b: NormBalance) => b.asset.address?.toLowerCase() ?? 'native';

export function snapshotOf(balances: NormBalance[]): Snapshot {
  const s: Snapshot = {};
  for (const b of balances) s[assetKey(b)] = { amount: b.amount, symbol: b.asset.symbol, priceUsd: b.priceUsd };
  return s;
}

/** Compara dos instantáneas. Sin instantánea previa = línea base, sin alertas. */
export function diffSnapshots(chain: ChainId, address: string, prev: Snapshot | undefined, curr: Snapshot,
                              cfg: MonitorConfig = DEFAULT_MONITOR, now = Date.now()): AlertEvent[] {
  if (!prev) return [];
  const ev: AlertEvent[] = [];
  for (const k of new Set([...Object.keys(prev), ...Object.keys(curr)])) {
    const p = prev[k], c = curr[k];
    const before = p?.amount ?? 0, after = c?.amount ?? 0, delta = after - before;
    if (delta === 0) continue;
    const symbol = (c ?? p).symbol, price = c?.priceUsd ?? p?.priceUsd;
    const valueUsd = price !== undefined ? Math.abs(delta) * price : undefined;
    const pct = before > 0 ? (Math.abs(delta) / before) * 100 : 100;
    if (valueUsd !== undefined && valueUsd < cfg.dustUsd) continue;
    const big = valueUsd !== undefined && valueUsd >= cfg.largeMoveUsd;
    if (!p && k !== 'native') {
      ev.push({ type: 'new_token', severity: big ? 'warning' : 'info', chain, address, at: now,
        message: `Nuevo token en la wallet: ${symbol}`, data: { asset: k, symbol, amount: after, valueUsd } });
      continue;
    }
    if (pct < cfg.minChangePct && !big) continue;
    ev.push({ type: 'balance_change', severity: big ? 'warning' : 'info', chain, address, at: now,
      message: `${symbol}: ${delta > 0 ? '+' : ''}${delta} (${pct.toFixed(1)}%)`,
      data: { asset: k, symbol, before, after, delta, pct, valueUsd } });
  }
  return ev;
}

/** Movimientos importantes a partir de transferencias normalizadas. */
export function classifyTransfers(txs: NormTx[], priceOf: (t: NormTx) => number | undefined,
                                  cfg: MonitorConfig = DEFAULT_MONITOR, now = Date.now()): AlertEvent[] {
  const ev: AlertEvent[] = [];
  for (const t of txs) {
    const price = priceOf(t); if (price === undefined) continue;
    const valueUsd = t.amount * price; if (valueUsd < cfg.largeMoveUsd) continue;
    ev.push({ type: 'large_movement', chain: t.chain, address: t.owner, at: now,
      severity: valueUsd >= cfg.largeMoveUsd * 10 ? 'critical' : 'warning',
      message: `Movimiento grande (${t.direction === 'in' ? 'entrada' : 'salida'}): ${t.amount} ${t.asset.symbol}`,
      data: { hash: t.hash, direction: t.direction, symbol: t.asset.symbol, amount: t.amount, valueUsd, counterparty: t.direction === 'in' ? t.from : t.to } });
  }
  return ev;
}
