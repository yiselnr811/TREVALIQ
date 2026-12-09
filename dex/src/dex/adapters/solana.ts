import { normalizeSolanaAddress } from '../address.ts';
import { RateLimiter } from '../limiter.ts';
import { RpcClient, SOLANA_READ_METHODS, type FetchLike } from '../rpc.ts';
import { endpointsFor, type ChainConfig } from '../chains.ts';
import { toAmount } from '../units.ts';
import type { AssetRef, ChainAdapter, NormBalance, NormTx, TokenRef, TransfersPage } from '../types.ts';

const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const MAX_TX_PER_POLL = 10;

export interface SolanaOptions { rpc?: RpcClient; fetchImpl?: FetchLike; env?: Record<string, string | undefined>; ratePerSec?: number }

export function createSolanaAdapter(cfg: ChainConfig, opts: SolanaOptions = {}): ChainAdapter {
  const rpc = opts.rpc ?? new RpcClient({ chain: 'solana', endpoints: endpointsFor(cfg, opts.env), allow: SOLANA_READ_METHODS,
    limiter: new RateLimiter(opts.ratePerSec ?? 2, 2), fetchImpl: opts.fetchImpl }); // público ≈ muy limitado: usar endpoint privado
  const native: AssetRef = { chain: 'solana', kind: 'native', symbol: 'SOL', decimals: 9 };
  const mk = (owner: string, asset: AssetRef, raw: bigint): NormBalance =>
    ({ chain: 'solana', owner, asset, raw: raw.toString(), amount: toAmount(raw, asset.decimals), at: Date.now() });

  return {
    chain: 'solana', network: cfg.network, validateAddress: normalizeSolanaAddress,

    async ping() {
      const t0 = Date.now();
      await rpc.call('getHealth');
      const head = Number(await rpc.call('getSlot'));
      return { latencyMs: Date.now() - t0, head };
    },
    async getNativeBalance(owner) {
      const o = normalizeSolanaAddress(owner);
      return mk(o, native, BigInt((await rpc.call('getBalance', [o, { commitment: 'confirmed' }])).value));
    },
    /** Descubre automáticamente todas las cuentas de token (SPL y Token-2022) del dueño. */
    async getTokenBalances(owner, _watch: TokenRef[] = []) {
      const o = normalizeSolanaAddress(owner); const byMint = new Map<string, NormBalance>();
      for (const programId of TOKEN_PROGRAMS) {
        const r = await rpc.call('getTokenAccountsByOwner', [o, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
        for (const acc of r.value ?? []) {
          const info = acc.account?.data?.parsed?.info; if (!info) continue;
          const amt = BigInt(info.tokenAmount.amount); if (amt === 0n) continue;
          const prev = byMint.get(info.mint); const total = amt + (prev ? BigInt(prev.raw) : 0n);
          byMint.set(info.mint, mk(o, { chain: 'solana', kind: 'token', address: info.mint, symbol: info.mint.slice(0, 4) + '…', decimals: info.tokenAmount.decimals }, total));
        }
      }
      return { balances: [...byMint.values()], skipped: [] };
    },
    /** Deltas de SOL y tokens a partir de las transacciones recientes. `cursor` = última firma vista. */
    async getTransfers(owner, cursor): Promise<TransfersPage> {
      const o = normalizeSolanaAddress(owner);
      const sigs: any[] = await rpc.call('getSignaturesForAddress', [o, { limit: MAX_TX_PER_POLL + 1, commitment: 'confirmed', ...(cursor ? { until: cursor } : {}) }]);
      if (!sigs.length) return { txs: [], cursor: cursor ?? '', truncated: false };
      const batch = sigs.slice(0, MAX_TX_PER_POLL); const txs: NormTx[] = [];
      for (const s of [...batch].reverse()) {
        const t = await rpc.call('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
        if (!t?.meta) continue;
        const status: NormTx['status'] = t.meta.err ? 'failed' : 'success';
        const keys: string[] = t.transaction.message.accountKeys.map((k: any) => (typeof k === 'string' ? k : k.pubkey));
        const idx = keys.indexOf(o);
        const base = { chain: 'solana' as const, hash: s.signature, owner: o, status, block: t.slot, time: t.blockTime ?? undefined };
        if (idx >= 0) {
          let d = BigInt(t.meta.postBalances[idx]) - BigInt(t.meta.preBalances[idx]);
          if (idx === 0) d += BigInt(t.meta.fee ?? 0); // el dueño pagó la comisión: no es movimiento propio
          if (d !== 0n) txs.push({ ...base, asset: native, kind: 'native', amount: Math.abs(toAmount(d, 9)), direction: d > 0n ? 'in' : 'out' });
        }
        const sum = (arr: any[] | undefined) => { const m = new Map<string, { v: bigint; dec: number }>();
          for (const b of arr ?? []) if (b.owner === o) m.set(b.mint, { v: (m.get(b.mint)?.v ?? 0n) + BigInt(b.uiTokenAmount.amount), dec: b.uiTokenAmount.decimals }); return m; };
        const pre = sum(t.meta.preTokenBalances), post = sum(t.meta.postTokenBalances);
        for (const mint of new Set([...pre.keys(), ...post.keys()])) {
          const dec = (post.get(mint) ?? pre.get(mint))!.dec; const d = (post.get(mint)?.v ?? 0n) - (pre.get(mint)?.v ?? 0n);
          if (d !== 0n) txs.push({ ...base, kind: 'token_transfer', amount: Math.abs(toAmount(d, dec)), direction: d > 0n ? 'in' : 'out',
            asset: { chain: 'solana', kind: 'token', address: mint, symbol: mint.slice(0, 4) + '…', decimals: dec } });
        }
      }
      return { txs, cursor: sigs[0].signature, truncated: sigs.length > MAX_TX_PER_POLL };
    },
    health: () => rpc.health(),
  };
}
