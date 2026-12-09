import { normalizeEvmAddress } from '../address.ts';
import { DexError } from '../errors.ts';
import { RateLimiter } from '../limiter.ts';
import { EVM_READ_METHODS, RpcClient, type FetchLike } from '../rpc.ts';
import { endpointsFor, type ChainConfig } from '../chains.ts';
import { hexToBig, toAmount } from '../units.ts';
import type { AssetRef, ChainAdapter, ContractEvent, NormBalance, NormTx, TokenRef, TransfersPage } from '../types.ts';

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const APPROVAL = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const SEL = { balanceOf: '0x70a08231', decimals: '0x313ce567', symbol: '0x95d89b41' };
const pad = (a: string) => a.slice(2).toLowerCase().padStart(64, '0');
const topicAddr = (t: string) => '0x' + t.slice(-40);

export function decodeAbiString(hex: string): string {
  const h = hex.replace(/^0x/, '');
  if (h.length === 64) return Buffer.from(h, 'hex').toString('utf8').replace(/\0+$/g, '');           // bytes32
  if (h.length >= 128) { const len = Number(BigInt('0x' + h.slice(64, 128))); return Buffer.from(h.slice(128, 128 + len * 2), 'hex').toString('utf8'); }
  return '';
}

export interface EvmOptions { rpc?: RpcClient; fetchImpl?: FetchLike; env?: Record<string, string | undefined>; ratePerSec?: number }

export function createEvmAdapter(cfg: ChainConfig, opts: EvmOptions = {}): ChainAdapter {
  const rpc = opts.rpc ?? new RpcClient({ chain: cfg.chain, endpoints: endpointsFor(cfg, opts.env), allow: EVM_READ_METHODS,
    limiter: new RateLimiter(opts.ratePerSec ?? 5, 5), fetchImpl: opts.fetchImpl });
  const native: AssetRef = { chain: cfg.chain, kind: 'native', symbol: cfg.nativeSymbol, decimals: cfg.nativeDecimals };
  const meta = new Map<string, AssetRef>();
  const chunk = cfg.logChunk ?? 1000;

  const validateAddress = (i: string) => normalizeEvmAddress(i, cfg.chain);
  const ethCall = (to: string, data: string) => rpc.call('eth_call', [{ to, data }, 'latest']);

  async function tokenMeta(t: TokenRef): Promise<AssetRef> {
    const addr = validateAddress(t.address); const k = addr.toLowerCase();
    const hit = meta.get(k); if (hit) return hit;
    const decimals = t.decimals ?? Number(hexToBig(await ethCall(addr, SEL.decimals)));
    let symbol = t.symbol ?? '';
    if (!symbol) { try { symbol = decodeAbiString(await ethCall(addr, SEL.symbol)); } catch { symbol = ''; } }
    const a: AssetRef = { chain: cfg.chain, kind: 'token', address: addr, symbol: symbol || addr.slice(0, 8), decimals };
    meta.set(k, a); return a;
  }
  const mkBalance = (owner: string, asset: AssetRef, raw: bigint): NormBalance =>
    ({ chain: cfg.chain, owner, asset, raw: raw.toString(), amount: toAmount(raw, asset.decimals), at: Date.now() });

  async function logsFor(filter: Record<string, unknown>, from: number, to: number) {
    const out: any[] = [];
    for (let s = from; s <= to; s += chunk) {
      const e = Math.min(s + chunk - 1, to);
      out.push(...await rpc.call('eth_getLogs', [{ ...filter, fromBlock: '0x' + s.toString(16), toBlock: '0x' + e.toString(16) }]));
    }
    return out;
  }

  return {
    chain: cfg.chain, network: cfg.network, validateAddress,

    async ping() {
      const t0 = Date.now();
      const id = Number(hexToBig(await rpc.call('eth_chainId')));
      if (id !== cfg.chainId) throw new DexError('CHAIN_MISMATCH', cfg.chain, `El endpoint responde chainId ${id}, se esperaba ${cfg.chainId}`);
      const head = Number(hexToBig(await rpc.call('eth_blockNumber')));
      return { latencyMs: Date.now() - t0, head };
    },

    async getNativeBalance(owner) {
      const o = validateAddress(owner);
      return mkBalance(o, native, hexToBig(await rpc.call('eth_getBalance', [o, 'latest'])));
    },

    /** Las RPC estándar NO enumeran tokens: se consulta la lista de contratos vigilados (watchlist). */
    async getTokenBalances(owner, watch = []) {
      const o = validateAddress(owner); const balances: NormBalance[] = []; const skipped: string[] = [];
      for (const t of watch) {
        try {
          const asset = await tokenMeta(t);
          const raw = hexToBig(await ethCall(asset.address!, SEL.balanceOf + pad(o)));
          if (raw > 0n) balances.push(mkBalance(o, asset, raw));
        } catch (e) {
          if (e instanceof DexError && (e.code === 'RPC_DOWN' || e.code === 'RATE_LIMIT')) throw e;
          skipped.push(t.address); // no es ERC-20 válido / revert
        }
      }
      return { balances, skipped };
    },

    /** Transferencias ERC-20 entrantes y salientes vía logs. Máx. 10 trozos por llamada; `cursor` = último bloque escaneado. */
    async getTransfers(owner, cursor): Promise<TransfersPage> {
      const o = validateAddress(owner); const me = o.toLowerCase();
      const head = Number(hexToBig(await rpc.call('eth_blockNumber')));
      const from = cursor ? Number(cursor) + 1 : Math.max(head - chunk + 1, 0);
      const to = Math.min(head, from + chunk * 10 - 1);
      if (from > head) return { txs: [], cursor: String(head), truncated: false };
      const [inc, out] = [
        await logsFor({ topics: [TRANSFER, null, '0x' + pad(o)] }, from, to),
        await logsFor({ topics: [TRANSFER, '0x' + pad(o)] }, from, to),
      ];
      const seen = new Set<string>(); const txs: NormTx[] = [];
      for (const l of [...inc, ...out]) {
        if (l.topics?.length !== 3) continue; // ERC-721 (4 topics) fuera de alcance
        const key = `${l.transactionHash}:${l.logIndex}`; if (seen.has(key)) continue; seen.add(key);
        const asset = await tokenMeta({ address: l.address }).catch(() => undefined); if (!asset) continue;
        const f = topicAddr(l.topics[1]).toLowerCase(), t = topicAddr(l.topics[2]).toLowerCase();
        txs.push({ chain: cfg.chain, hash: l.transactionHash, owner: o, from: f, to: t, asset, kind: 'token_transfer', status: 'success',
          amount: toAmount(hexToBig(l.data), asset.decimals), block: Number(hexToBig(l.blockNumber)),
          direction: f === me && t === me ? 'self' : t === me ? 'in' : 'out' });
      }
      txs.sort((a, b) => (a.block ?? 0) - (b.block ?? 0));
      return { txs, cursor: String(to), truncated: to < head };
    },

    /** Actividad de un contrato vigilado (solo lectura de logs). Exige que la dirección sea un contrato. */
    async getContractEvents(contract, fromBlock, toBlock) {
      const c = validateAddress(contract);
      if ((await rpc.call('eth_getCode', [c, 'latest'])) === '0x') throw new DexError('INVALID_ADDRESS', cfg.chain, 'La dirección no es un contrato');
      const head = Number(hexToBig(await rpc.call('eth_blockNumber')));
      const to = Math.min(toBlock ?? head, fromBlock + chunk * 10 - 1, head);
      const logs = await logsFor({ address: c }, fromBlock, to);
      const events: ContractEvent[] = logs.map((l: any) => {
        const t0 = l.topics?.[0]; const known = t0 === TRANSFER || t0 === APPROVAL;
        return { chain: cfg.chain, contract: c, txHash: l.transactionHash, block: Number(hexToBig(l.blockNumber)),
          logIndex: Number(hexToBig(l.logIndex)), topic0: t0,
          name: t0 === TRANSFER ? 'Transfer' : t0 === APPROVAL ? 'Approval' : 'Unknown',
          args: known && l.topics.length === 3 ? { a: topicAddr(l.topics[1]), b: topicAddr(l.topics[2]), value: hexToBig(l.data).toString() } : undefined };
      });
      return { events, cursor: String(to) };
    },
    health: () => rpc.health(),
  };
}
