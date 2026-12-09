import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256, normalizeEvmAddress, normalizeSolanaAddress, assertNotSecret } from '../src/dex/address.ts';
import { RpcClient, EVM_READ_METHODS, SOLANA_READ_METHODS } from '../src/dex/rpc.ts';
import { createEvmAdapter } from '../src/dex/adapters/evm.ts';
import { createSolanaAdapter } from '../src/dex/adapters/solana.ts';
import { getChainConfig } from '../src/dex/chains.ts';
import { PriceService, priceId } from '../src/dex/prices.ts';
import { diffSnapshots, classifyTransfers } from '../src/dex/monitor.ts';
import { WatchService, MemoryWatchStore, MAX_WATCHES_PER_USER } from '../src/dex/service.ts';
import { DexError } from '../src/dex/errors.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const hex = (n: bigint | number, w = 64) => '0x' + BigInt(n).toString(16).padStart(w, '0');
const rpcFetch = (h: Record<string, (p: any[]) => any>, log: string[] = []) => async (_u: string, init: any) => {
  const b = JSON.parse(init.body); log.push(b.method);
  const fn = h[b.method];
  if (!fn) return { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: b.id, error: { code: -32601, message: 'method not found' } }) };
  try { const result = fn(b.params); return { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: b.id, result }) }; }
  catch (e: any) { return { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: b.id, error: { code: 3, message: e.message } }) }; }
};
const rpc = (chain: string, f: any, eps = ['https://a.example/key123'], allow = EVM_READ_METHODS) =>
  new RpcClient({ chain, endpoints: eps, allow, fetchImpl: f });
const OWNER = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const USDC = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';

test('keccak256: vectores conocidos', () => {
  assert.equal(keccak256(enc('')), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(keccak256(enc('abc')), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
});

test('EVM: checksum EIP-55 (vectores oficiales) y normalización', () => {
  for (const a of ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB', '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb']) assert.equal(normalizeEvmAddress(a), a);
  assert.equal(normalizeEvmAddress(OWNER.toLowerCase()), OWNER);
  assert.throws(() => normalizeEvmAddress('0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'), (e: any) => e.code === 'INVALID_ADDRESS');
  assert.throws(() => normalizeEvmAddress('0x123'), (e: any) => e.code === 'INVALID_ADDRESS');
});

test('Solana: validación base58 de 32 bytes', () => {
  normalizeSolanaAddress('11111111111111111111111111111111');
  normalizeSolanaAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  for (const bad of [OWNER, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1O', 'abc'])
    assert.throws(() => normalizeSolanaAddress(bad), (e: any) => e.code === 'INVALID_ADDRESS');
});

test('Secretos: rechaza clave privada, semilla y keypair; acepta direcciones públicas', () => {
  const b58 = (bytes: number[]) => { const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
    let s = ''; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } return '1'.repeat(bytes.findIndex(b => b !== 0)) + s; };
  const secrets = ['0x' + 'ab'.repeat(32), 'ab'.repeat(32),
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    '[' + Array.from({ length: 64 }, (_, i) => i + 1).join(',') + ']', b58(Array.from({ length: 64 }, (_, i) => (i * 7 + 1) % 256))];
  for (const s of secrets) assert.throws(() => assertNotSecret(s), (e: any) => e.code === 'SECRET_REJECTED' && !e.message.includes(s));
  assertNotSecret(OWNER); assertNotSecret('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'); assertNotSecret('Mi wallet principal');
});

test('RPC: bloquea métodos de escritura antes de enviar nada', async () => {
  const log: string[] = []; const c = rpc('ethereum', rpcFetch({}, log));
  for (const m of ['eth_sendRawTransaction', 'eth_sendTransaction', 'eth_sign', 'personal_sign'])
    await assert.rejects(c.call(m, []), (e: any) => e.code === 'BLOCKED_METHOD');
  const s = rpc('solana', rpcFetch({}, log), ['https://s.example'], SOLANA_READ_METHODS);
  for (const m of ['sendTransaction', 'simulateTransaction', 'requestAirdrop'])
    await assert.rejects(s.call(m, []), (e: any) => e.code === 'BLOCKED_METHOD');
  assert.equal(log.length, 0);
});

test('RPC: failover, RPC_DOWN, RATE_LIMIT y host sin claves', async () => {
  const calls: string[] = [];
  const f = async (u: string, init: any) => { calls.push(u);
    if (u.includes('bad')) return { status: 503, text: async () => '' };
    return { status: 200, text: async () => JSON.stringify({ result: '0x1', id: JSON.parse(init.body).id }) }; };
  const c = rpc('ethereum', f, ['https://bad.example/SECRETKEY', 'https://good.example']);
  assert.equal(await c.call('eth_blockNumber'), '0x1');
  assert.deepEqual(calls, ['https://bad.example/SECRETKEY', 'https://good.example']);
  assert.ok(!JSON.stringify(c.health()).includes('SECRETKEY'));
  const down = rpc('ethereum', async () => ({ status: 500, text: async () => '' }));
  await assert.rejects(down.call('eth_blockNumber'), (e: any) => e.code === 'RPC_DOWN');
  const lim = rpc('ethereum', async () => ({ status: 429, text: async () => '' }));
  await assert.rejects(lim.call('eth_blockNumber'), (e: any) => e.code === 'RATE_LIMIT');
  const range = rpc('ethereum', async (_u: string, i: any) => ({ status: 200, text: async () => JSON.stringify({ error: { code: -32000, message: 'query returned more than 10000 results' } }) }));
  await assert.rejects(range.call('eth_getLogs', [{}]), (e: any) => e.code === 'RANGE');
});

const evmHandlers = (extra: Record<string, any> = {}) => ({
  eth_chainId: () => '0x1', eth_blockNumber: () => '0x3e8', // 1000
  eth_getBalance: () => '0x14d1120d7b160000',               // 1.5 ETH
  eth_call: (p: any[]) => { const d: string = p[0].data;
    if (d.startsWith('0x313ce567')) return hex(6); if (d.startsWith('0x95d89b41')) return '0x' + hex(32, 64).slice(2) + hex(4, 64).slice(2) + '55534443'.padEnd(64, '0');
    if (d.startsWith('0x70a08231')) return p[0].to === USDC ? hex(2_500_000) : (() => { throw new Error('execution reverted'); })();
    throw new Error('x'); },
  ...extra,
});

test('EVM: ping, balance nativo, tokens (con skip de contratos inválidos)', async () => {
  const a = createEvmAdapter(getChainConfig('ethereum'), { rpc: rpc('ethereum', rpcFetch(evmHandlers())) });
  assert.equal((await a.ping()).head, 1000);
  assert.equal((await a.getNativeBalance(OWNER)).amount, 1.5);
  const t = await a.getTokenBalances(OWNER, [{ address: USDC }, { address: '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb' }]);
  assert.equal(t.balances[0].amount, 2.5); assert.equal(t.balances[0].asset.symbol, 'USDC');
  assert.deepEqual(t.skipped, ['0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb']);
  const bad = createEvmAdapter(getChainConfig('base'), { rpc: rpc('base', rpcFetch(evmHandlers())) }); // responde chainId 1, se esperaba 8453
  await assert.rejects(bad.ping(), (e: any) => e.code === 'CHAIN_MISMATCH');
});

test('EVM: transferencias ERC-20 entrantes/salientes y eventos de contrato', async () => {
  const other = '0x' + '11'.repeat(20); const topicOf = (a: string) => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
  const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const log = (from: string, to: string, v: number, i: number) => ({ address: USDC, topics: [T, topicOf(from), topicOf(to)], data: hex(v),
    transactionHash: '0xh' + i, logIndex: hex(i, 1), blockNumber: hex(990 + i, 1) });
  const a = createEvmAdapter(getChainConfig('ethereum'), { rpc: rpc('ethereum', rpcFetch(evmHandlers({
    eth_getLogs: (p: any[]) => p[0].topics?.[2] ? [log(other, OWNER, 5_000_000, 1)] : [log(OWNER, other, 1_000_000, 2), { ...log(OWNER, other, 1, 3), topics: [T, topicOf(OWNER), topicOf(other), topicOf(other)] }],
    eth_getCode: () => '0x6080' }))) });
  const r = await a.getTransfers(OWNER);
  assert.deepEqual(r.txs.map(t => [t.direction, t.amount]), [['in', 5], ['out', 1]]); // NFT (4 topics) ignorado
  assert.equal(r.cursor, '1000');
  const ev = await a.getContractEvents!(USDC, 990);
  assert.equal(ev.events[0].name, 'Transfer');
});

test('Solana: balance, tokens agregados y deltas de transacciones', async () => {
  const O = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'; const MINT = 'So11111111111111111111111111111111111111112';
  const acct = (amt: string) => ({ account: { data: { parsed: { info: { mint: MINT, tokenAmount: { amount: amt, decimals: 6 } } } } } });
  const a = createSolanaAdapter(getChainConfig('solana'), { rpc: rpc('solana', rpcFetch({
    getHealth: () => 'ok', getSlot: () => 55, getBalance: () => ({ value: 2_000_000_000 }),
    getTokenAccountsByOwner: (p: any[]) => ({ value: p[1].programId.startsWith('Tokenkeg') ? [acct('1000000'), acct('500000')] : [] }),
    getSignaturesForAddress: () => [{ signature: 'sig2' }, { signature: 'sig1' }],
    getTransaction: (p: any[]) => ({ slot: 9, blockTime: 1, transaction: { message: { accountKeys: [{ pubkey: 'FEE' }, { pubkey: O }] } },
      meta: { err: null, fee: 5000, preBalances: [0, 1_000_000_000], postBalances: [0, 3_000_000_000],
        preTokenBalances: [], postTokenBalances: [{ owner: O, mint: MINT, uiTokenAmount: { amount: '2000000', decimals: 6 } }] } }),
  }), ['https://s.example'], SOLANA_READ_METHODS) });
  assert.equal((await a.getNativeBalance(O)).amount, 2);
  assert.equal((await a.getTokenBalances(O)).balances[0].amount, 1.5);
  const t = await a.getTransfers(O);
  assert.deepEqual(t.txs.map(x => [x.kind, x.direction, x.amount]).slice(0, 2), [['native', 'in', 2], ['token_transfer', 'in', 2]]);
  assert.equal(t.cursor, 'sig2');
});

test('Precios: ids, testnet sin precio, parseo y caché', async () => {
  assert.equal(priceId({ chain: 'ethereum', kind: 'native', symbol: 'ETH', decimals: 18 }), 'coingecko:ethereum');
  assert.equal(priceId({ chain: 'bsc', kind: 'token', address: USDC, symbol: 'X', decimals: 6 }), `bsc:${USDC.toLowerCase()}`);
  assert.equal(priceId({ chain: 'ethereum', kind: 'native', symbol: 'ETH', decimals: 18 }, 'testnet'), '');
  let n = 0;
  const p = new PriceService({ fetchImpl: async () => { n++; return { status: 200, text: async () => JSON.stringify({ coins: { 'coingecko:ethereum': { price: 3000, symbol: 'ETH', timestamp: 1 } } }) }; } });
  assert.equal((await p.getPrices(['coingecko:ethereum'])).get('coingecko:ethereum')!.usd, 3000);
  await p.getPrices(['coingecko:ethereum']); assert.equal(n, 1);
  const failing = new PriceService({ fetchImpl: async () => { throw new Error('net'); } });
  assert.equal((await failing.getPrices(['x'])).size, 0); // no lanza
});

test('Monitor: cambios de balance, token nuevo, polvo y movimientos grandes', () => {
  const prev = { native: { amount: 10, symbol: 'ETH', priceUsd: 3000 }, tkn: { amount: 100, symbol: 'AAA', priceUsd: 1 } };
  const curr = { native: { amount: 5, symbol: 'ETH', priceUsd: 3000 }, tkn: { amount: 100.5, symbol: 'AAA', priceUsd: 1 }, nw: { amount: 50, symbol: 'NEW', priceUsd: 2 } };
  const ev = diffSnapshots('ethereum', OWNER, prev, curr);
  assert.deepEqual(ev.map(e => e.type).sort(), ['balance_change', 'new_token']); // +0.5 AAA = $0.5 → polvo, ignorado
  assert.equal(ev.find(e => e.type === 'balance_change')!.severity, 'warning'); // $15 000
  assert.deepEqual(diffSnapshots('ethereum', OWNER, undefined, curr), []);
  const big = classifyTransfers([{ chain: 'ethereum', hash: '0x1', owner: OWNER, asset: { chain: 'ethereum', kind: 'native', symbol: 'ETH', decimals: 18 },
    amount: 100, direction: 'out', kind: 'native', status: 'success' }], () => 3000);
  assert.equal(big[0].severity, 'critical');
});

const fake = (script: (() => any)[]) => ({ chain: 'ethereum', network: 'mainnet', validateAddress: (a: string) => normalizeEvmAddress(a),
  ping: async () => { const r = script.shift()!(); return r; },
  getNativeBalance: async (o: string) => ({ chain: 'ethereum', owner: o, asset: { chain: 'ethereum', kind: 'native', symbol: 'ETH', decimals: 18 }, raw: '0', amount: 1, at: 0 }),
  getTokenBalances: async () => ({ balances: [], skipped: [] }), getTransfers: async () => ({ txs: [], cursor: '1', truncated: false }),
  health: () => [] }) as any;

test('Servicio: rechaza secretos, deduplica y limita', async () => {
  const s = new WatchService(new MemoryWatchStore(), { adapterFactory: () => fake([]), prices: new PriceService({ fetchImpl: async () => ({ status: 500, text: async () => '' }) }) });
  await assert.rejects(s.register('u', { chain: 'ethereum', address: '0x' + 'ab'.repeat(32) }), (e: any) => e.code === 'SECRET_REJECTED');
  await assert.rejects(s.register('u', { chain: 'ethereum', address: OWNER, label: 'ab'.repeat(32) }), (e: any) => e.code === 'SECRET_REJECTED');
  const a = await s.register('u', { chain: 'ethereum', address: OWNER.toLowerCase() });
  assert.equal((await s.register('u', { chain: 'ethereum', address: OWNER })).id, a.id);
  const st = new MemoryWatchStore(); const s2 = new WatchService(st, { adapterFactory: () => fake([]) });
  for (let i = 0; i < MAX_WATCHES_PER_USER; i++) await s2.register('u', { chain: 'ethereum', address: '0x' + i.toString(16).padStart(40, '0') });
  await assert.rejects(s2.register('u', { chain: 'ethereum', address: OWNER }), (e: any) => e.code === 'LIMIT');
});

test('Servicio: rpc_down tras 3 fallos y rpc_recovered', async () => {
  const fail = () => { throw new DexError('RPC_DOWN', 'ethereum', 'caído'); }; const ok = () => ({ latencyMs: 1, head: 1 });
  const s = new WatchService(new MemoryWatchStore(), { adapterFactory: () => fake([fail, fail, fail, fail, ok]),
    prices: new PriceService({ fetchImpl: async () => ({ status: 500, text: async () => '' }) }) });
  const w = await s.register('u', { chain: 'ethereum', address: OWNER });
  assert.deepEqual([...await s.poll(w.id), ...await s.poll(w.id)], []);
  assert.deepEqual((await s.poll(w.id)).map(e => e.type), ['rpc_down']);
  assert.deepEqual(await s.poll(w.id), []);                                 // sin alertas repetidas
  assert.deepEqual((await s.poll(w.id)).map(e => e.type), ['rpc_recovered']);
});
