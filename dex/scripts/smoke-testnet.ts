// Prueba REAL contra redes de prueba (requiere red). Uso:
//   node scripts/smoke-testnet.ts [direccion_evm] [direccion_solana]
// No usa claves ni firma nada: solo lecturas.
import { createAdapter } from '../src/dex/adapters/index.ts';
import type { ChainId } from '../src/dex/types.ts';

const evm = process.argv[2] ?? '0x0000000000000000000000000000000000000000';
const sol = process.argv[3] ?? '11111111111111111111111111111111';
for (const chain of ['ethereum', 'bsc', 'arbitrum', 'base', 'solana'] as ChainId[]) {
  const a = createAdapter(chain, 'testnet');
  try {
    const p = await a.ping();
    const b = await a.getNativeBalance(chain === 'solana' ? sol : evm);
    console.log(`OK   ${chain}/testnet head=${p.head} ${p.latencyMs}ms balance=${b.amount} ${b.asset.symbol}`);
  } catch (e: any) { console.log(`FAIL ${chain}/testnet ${e.code ?? ''} ${e.message}`); }
}
