export const toAmount = (raw: bigint, decimals: number): number => {
  const neg = raw < 0n; const s = (neg ? -raw : raw).toString().padStart(decimals + 1, '0');
  const n = Number(decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s);
  return neg ? -n : n;
};
export const hexToBig = (h: unknown): bigint => (typeof h === 'string' && h.length > 2 ? BigInt(h) : 0n);
