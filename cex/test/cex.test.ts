import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { binanceSign, createBinance } from '../src/cex/adapters/binance.ts';
import { createBybit } from '../src/cex/adapters/bybit.ts';
import { createOkx } from '../src/cex/adapters/okx.ts';
import { createKucoin } from '../src/cex/adapters/kucoin.ts';
import { HttpClient, RateLimiter } from '../src/cex/http.ts';
import { Vault } from '../src/cex/vault.ts';
import { CexService, MemoryStore, toPublic } from '../src/cex/service.ts';
import { CexError } from '../src/cex/errors.ts';

const mockHttp = (ex: string, handler: (url: string, init: any) => any, status = 200) =>
  new HttpClient({ exchange: ex, baseUrl: 'https://x', maxRetries: 0, sleep: async () => {},
    fetchImpl: async (url, init) => ({ status, headers: { get: () => null },
      text: async () => JSON.stringify(handler(url, init)) }) });
const creds = { apiKey: 'K', apiSecret: 'S', passphrase: 'P' };
const vault = () => new Vault(randomBytes(32).toString('base64'));

test('Binance: vector oficial de firma HMAC', () => {
  const q = 'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559';
  assert.equal(binanceSign('NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j', q),
    'c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71');
});

test('Binance: balances y permisos de solo lectura', async () => {
  const h = mockHttp('binance', url => url.includes('apiRestrictions')
    ? { enableReading: true, enableWithdrawals: false, enableSpotAndMarginTrading: false }
    : { balances: [{ asset: 'BTC', free: '1.5', locked: '0.5' }, { asset: 'ETH', free: '0', locked: '0' }] });
  const a = createBinance(creds, {}, h);
  const p = await a.getPermissions();
  assert.equal(p.canTrade, false); assert.equal(p.canWithdraw, false); assert.equal(p.verified, true);
  assert.deepEqual(await a.getBalances(), [{ asset: 'BTC', free: 1.5, locked: 0.5, total: 2 }]);
});

test('Bybit: detecta key con trading', async () => {
  const a = createBybit(creds, {}, mockHttp('bybit', () => ({ retCode: 0, result: { readOnly: 0, permissions: { Spot: ['SpotTrade'] } } })));
  assert.equal((await a.getPermissions()).canTrade, true);
});

test('Bybit: error de IP -> PERMISSION', async () => {
  const a = createBybit(creds, {}, mockHttp('bybit', () => ({ retCode: 10010 })));
  await assert.rejects(a.getBalances(), (e: any) => e.code === 'PERMISSION');
});

test('OKX: solo read_only es seguro; requiere passphrase', async () => {
  const mk = (perm: string) => createOkx(creds, {}, mockHttp('okx', () => ({ code: '0', data: [{ perm }] })));
  assert.equal((await mk('read_only').getPermissions()).canTrade, false);
  assert.equal((await mk('withdraw').getPermissions()).canWithdraw, true);
  assert.throws(() => createOkx({ apiKey: 'K', apiSecret: 'S' }), (e: any) => e.code === 'AUTH');
});

test('KuCoin: permisos no verificables; agrega balances por moneda', async () => {
  const a = createKucoin(creds, {}, mockHttp('kucoin', () => ({ code: '200000', data: [
    { currency: 'USDT', balance: '10', available: '8', holds: '2', type: 'main' },
    { currency: 'USDT', balance: '5', available: '5', holds: '0', type: 'trade' }] })));
  assert.equal((await a.getPermissions()).verified, false);
  assert.deepEqual(await a.getBalances(), [{ asset: 'USDT', free: 13, locked: 2, total: 15 }]);
});

test('HttpClient: solo GET y 429 -> RATE_LIMIT; 451 -> REGION', async () => {
  const mk = (status: number) => new HttpClient({ exchange: 't', baseUrl: 'https://x', maxRetries: 0, sleep: async () => {},
    fetchImpl: async () => ({ status, headers: { get: () => null }, text: async () => '{}' }) });
  await assert.rejects(mk(429).get('/a'), (e: any) => e.code === 'RATE_LIMIT');
  await assert.rejects(mk(451).get('/a'), (e: any) => e.code === 'REGION');
});

test('RateLimiter: espera cuando se agota la ráfaga', async () => {
  let t = 0; const sleeps: number[] = [];
  const rl = new RateLimiter(2, 2, () => t, async ms => { sleeps.push(ms); t += ms; });
  await rl.take(); await rl.take(); await rl.take();
  assert.ok(sleeps.length >= 1);
});

test('Vault: roundtrip y AAD ligado a la conexión', () => {
  const v = vault(); const blob = v.encrypt(creds, 'conn-1');
  assert.deepEqual(v.decrypt(blob, 'conn-1'), creds);
  assert.throws(() => v.decrypt(blob, 'conn-2'));
  assert.ok(!blob.includes('"S"') && !blob.includes('apiSecret'));
});

const svc = (perm: string) => {
  const store = new MemoryStore();
  const factories: any = { okx: (c: any, o: any) => createOkx(c, o, mockHttp('okx', () => ({ code: '0', data: [{ perm }] }))) };
  return { store, s: new CexService(store, vault(), factories) };
};

test('Servicio: rechaza keys con permisos peligrosos y no guarda nada', async () => {
  const { store, s } = svc('trade');
  await assert.rejects(s.connect('u1', 'okx', creds), (e: any) => e.code === 'UNSAFE_PERMISSIONS');
  assert.equal((await store.listAll()).length, 0);
});

test('Servicio: conecta, no filtra secretos y revoca', async () => {
  const { store, s } = svc('read_only');
  const r = await s.connect('u1', 'okx', creds);
  assert.ok(!JSON.stringify(toPublic(r)).includes('encrypted'));
  await assert.rejects(s.adapter(r.id, 'otro-usuario'), (e: any) => e.code === 'PERMISSION');
  await s.revoke(r.id, 'u1');
  assert.equal(await store.get(r.id), undefined);
});

test('Servicio: healthCheck marca permission_error y disconnected', async () => {
  const store = new MemoryStore(); let mode = 'ok';
  const factories: any = { okx: (c: any, o: any) => createOkx(c, o, mockHttp('okx', () =>
    mode === 'auth' ? { code: '50113' } : { code: '0', data: [{ perm: 'read_only' }] })) };
  const s = new CexService(store, vault(), factories);
  const r = await s.connect('u1', 'okx', creds);
  mode = 'auth';
  assert.equal((await s.healthCheck(r.id))!.status, 'permission_error');
  const broken: any = { okx: () => { throw new CexError('NETWORK', 'okx', 'caído'); } };
  const s2 = new CexService(store, (s as any).vault, broken);
  for (let i = 0; i < 3; i++) await s2.healthCheck(r.id);
  assert.equal((await store.get(r.id))!.status, 'disconnected');
});
