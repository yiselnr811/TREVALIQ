import { DexError } from './errors.ts';

/* ---------- Keccak-256 (BigInt) para checksum EIP-55 ---------- */
const M = (1n << 64n) - 1n;
const rotl = (x: bigint, n: number) => n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M;
const RC: bigint[] = []; const ROT: number[] = new Array(25).fill(0);
(() => {
  let R = 1;
  for (let r = 0; r < 24; r++) {
    let rc = 0n;
    for (let j = 0; j < 7; j++) {
      R = ((R << 1) ^ ((R >> 7) * 0x71)) % 256;
      if (R & 2) rc ^= 1n << BigInt((1 << j) - 1);
    }
    RC.push(rc);
  }
  let x = 1, y = 0;
  for (let t = 0; t < 24; t++) { ROT[x + 5 * y] = (((t + 1) * (t + 2)) / 2) % 64; [x, y] = [y, (2 * x + 3 * y) % 5]; }
})();
function keccakF(A: bigint[]) {
  for (let r = 0; r < 24; r++) {
    const C = [0, 1, 2, 3, 4].map(x => A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20]);
    for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 5; y++) A[x + 5 * y] ^= D; }
    const B: bigint[] = new Array(25).fill(0n);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], ROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++)
      A[x + 5 * y] = B[x + 5 * y] ^ (~B[((x + 1) % 5) + 5 * y] & M & B[((x + 2) % 5) + 5 * y]);
    A[0] ^= RC[r];
  }
}
export function keccak256(data: Uint8Array): string {
  const rate = 136, A: bigint[] = new Array(25).fill(0n);
  const padLen = rate - (data.length % rate);
  const buf = new Uint8Array(data.length + padLen); buf.set(data); buf[data.length] ^= 0x01; buf[buf.length - 1] ^= 0x80;
  for (let off = 0; off < buf.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(buf[off + i * 8 + b]); A[i] ^= v; }
    keccakF(A);
  }
  let out = '';
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) out += Number((A[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
  return out;
}

/* ---------- EVM ---------- */
export function toChecksum(addr: string): string {
  const lower = addr.slice(2).toLowerCase();
  const h = keccak256(new TextEncoder().encode(lower));
  return '0x' + [...lower].map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}
/** Valida y devuelve la dirección en formato checksum. Si viene en mayúsculas/minúsculas mixtas, el checksum debe ser correcto. */
export function normalizeEvmAddress(input: string, chain = 'evm'): string {
  const s = input.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) throw new DexError('INVALID_ADDRESS', chain, 'Dirección EVM no válida');
  const body = s.slice(2);
  const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
  const cs = toChecksum(s);
  if (mixed && cs !== s) throw new DexError('INVALID_ADDRESS', chain, 'Checksum de la dirección incorrecto');
  return cs;
}

/* ---------- Solana / base58 ---------- */
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58Decode(s: string): Uint8Array | undefined {
  let n = 0n;
  for (const c of s) { const i = ALPHA.indexOf(c); if (i < 0) return undefined; n = n * 58n + BigInt(i); }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  let zeros = 0; for (const c of s) { if (c === '1') zeros++; else break; }
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes]);
}
export function normalizeSolanaAddress(input: string): string {
  const s = input.trim();
  const d = s.length >= 32 && s.length <= 44 ? base58Decode(s) : undefined;
  if (!d || d.length !== 32) throw new DexError('INVALID_ADDRESS', 'solana', 'Dirección Solana no válida');
  return s;
}

/* ---------- Rechazo de secretos ---------- */
/**
 * Si el usuario pega por error una frase semilla o clave privada, se rechaza
 * SIN repetir ni registrar el contenido. Los llamadores no deben loguear el body.
 */
export function assertNotSecret(input: string): void {
  const s = input.trim();
  const words = s.split(/\s+/);
  const isSeed = words.length >= 12 && words.length <= 24 && words.every(w => /^[a-z]{3,8}$/.test(w));
  const isHexKey = /^(0x)?[0-9a-fA-F]{64}$/.test(s);
  const isXprv = /^[xyzt]prv[1-9A-HJ-NP-Za-km-z]{50,}$/.test(s);
  let isSolKey = false;
  if (s.startsWith('[') && /^\[\s*\d{1,3}(\s*,\s*\d{1,3}){63}\s*\]$/.test(s)) isSolKey = true;   // keypair JSON
  else if (s.length >= 80 && s.length <= 90) isSolKey = base58Decode(s)?.length === 64;          // secretKey base58
  if (isSeed || isHexKey || isXprv || isSolKey)
    throw new DexError('SECRET_REJECTED', 'any',
      'Eso parece una clave privada o frase semilla. TREVALIQ solo necesita la dirección PÚBLICA. No la compartas con nadie.');
}
