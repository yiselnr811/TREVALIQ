# TREVALIQ by YEMG — Fase 4: Integración DEX (solo supervisión)

## Alcance y límites de seguridad
- Solo **direcciones públicas**. No se piden ni se guardan frases semilla, claves privadas ni credenciales de wallet.
- `assertNotSecret()` rechaza (sin repetir el contenido) semillas BIP-39, claves hex de 64 caracteres, `xprv`, keypairs de Solana (JSON o base58 de 64 bytes). Aplica a la dirección **y** a la etiqueta. El backend no debe registrar el cuerpo de esa petición.
  Límite conocido: una *semilla* de Solana de 32 bytes en base58 es indistinguible de una dirección pública.
- El cliente RPC solo permite una lista blanca de métodos de lectura (`EVM_READ_METHODS`, `SOLANA_READ_METHODS`). `eth_sendRawTransaction`, `eth_sign`, `sendTransaction`, `simulateTransaction`, `requestAirdrop`… se bloquean **antes** de salir del proceso (`BLOCKED_METHOD`).
- No existe código de firma, envío, aprobaciones ni interacción con contratos. La actividad de contratos son solo logs de lectura, y exige que la dirección sea un contrato (`eth_getCode`).
- Una dirección es un dato público, no una prueba de identidad: registrarla no demuestra que el usuario la controle.

## Compatibilidad real de proveedores (verificada)
| Tema | Hallazgo | Decisión |
|---|---|---|
| Etherscan V2 (historial de txs nativas) | Una clave gratuita cubre varias cadenas, pero según un cliente de terceros desde nov-2025 el plan gratuito **no sirve logs de Base, Optimism ni BNB**; además Etherscan pasa Arbitrum a un pozo gratuito compartido desde 01-nov-2026 | **No se depende del explorador.** Las transferencias ERC-20 se leen por `eth_getLogs` del RPC. El historial de ETH/BNB nativo requiere un explorador/indexador de pago o propio (no incluido) |
| RPC público de Solana | Limitado, sin SLA, no recomendado en producción; `getSignaturesForAddress` es costoso | Endpoint **privado** vía `TREVALIQ_RPC_SOLANA`; el público solo para desarrollo; tope de 10 txs por ciclo |
| Precios | DefiLlama `coins.llama.fi/prices/current/{id}` es gratuito y sin clave; ids `coingecko:ethereum`, `chain:contrato` | `PriceService` con caché 60 s; si falla, la supervisión continúa sin valor USD |
| RPC EVM estándar | **No enumera tokens** de una wallet | EVM: lista de tokens vigilados (watchlist) por usuario. Solana: descubrimiento automático (SPL + Token-2022). Para descubrimiento EVM completo habría que añadir un indexador (Alchemy/Moralis…), fuera de esta fase |
| `eth_getLogs` | Los proveedores limitan el rango/resultados | Trozos de 1000 bloques, máx. 10 por ciclo, `cursor` persistente, error `RANGE` |

Verificar antes de producción: límites y términos vigentes de cada proveedor, y que los RPC públicos por defecto sigan operativos (son solo para desarrollo).

## Redes
Ethereum (1), BNB Smart Chain (56), Arbitrum One (42161), Base (8453), Solana. Testnets: Sepolia (11155111), BSC testnet (97), Arbitrum Sepolia (421614), Base Sepolia (84532), Solana devnet (sin precios).
`ping()` en EVM comprueba `eth_chainId`: si un endpoint responde otra red → `CHAIN_MISMATCH`.

## Estructura
```
src/dex/
  address.ts   keccak256 + checksum EIP-55, base58 Solana, assertNotSecret
  rpc.ts       RpcClient: lista blanca, failover, cooldown, límite de frecuencia, host sin claves
  adapters/    evm.ts (ETH/BSC/ARB/BASE) · solana.ts · index.ts (createAdapter)
  prices.ts    PriceService (DefiLlama) + priceId
  monitor.ts   diffSnapshots · classifyTransfers → AlertEvent
  service.ts   WatchService (register / poll / remove) + WatchStore
```
Los adaptadores devuelven estructuras comunes (`NormBalance`, `NormTx`, `NormPrice`, `ContractEvent`). El motor de alertas solo consume `AlertEvent` (`balance_change`, `new_token`, `large_movement`, `contract_activity`, `rpc_down`, `rpc_recovered`) y no conoce ninguna cadena.

## Errores (`DexError.code`)
`INVALID_ADDRESS`, `SECRET_REJECTED`, `BLOCKED_METHOD`, `RPC_DOWN`, `RATE_LIMIT`, `RANGE`, `UNSUPPORTED`, `CHAIN_MISMATCH`, `PROVIDER`, `LIMIT`.
Fallo de conexión: 3 ciclos fallidos seguidos → `rpc_down` (una sola vez) y `rpc_recovered` al volver. `RATE_LIMIT` es transitorio y no cuenta como caída.

## Integración con Render
Variables (secretas, pueden contener API keys en la URL): `TREVALIQ_RPC_ETHEREUM`, `_BSC`, `_ARBITRUM`, `_BASE`, `_SOLANA` y variantes `_TESTNET`; lista separada por comas (se prueban en orden, con los públicos como último recurso).
- Cron Job de Render (p. ej. cada 2–5 min): `for id of store.listAll(): events = await service.poll(id)` → entregar `events` al motor de alertas existente.
- Persistencia: implementar `WatchStore` sobre la base de datos del backend (la incluida es en memoria).
- Endpoints sugeridos: `POST /dex/watches`, `GET /dex/watches`, `DELETE /dex/watches/:id`. La APK solo recibe `toPublic()`.
- Los endpoints RPC pueden contener claves: nunca registrarlos; `health()` expone solo el host.

## Pruebas
- `npm test`: 13 pruebas con RPC simulado (vectores keccak/EIP-55, base58, secretos, lista blanca, failover, balances, transferencias, precios, monitor, servicio).
- `node scripts/smoke-testnet.ts [dir_evm] [dir_solana]`: lecturas reales contra testnets (requiere red; no se ejecutó en este entorno).

## Pendiente / siguientes pasos
Posiciones DeFi (Aave, Uniswap…: no hay fuente única fiable; añadir por protocolo con ABIs verificadas), historial de transacciones nativas EVM, descubrimiento de tokens EVM por indexador, NFTs, detección de cambios de nombre/SPL de Solana por símbolo (hoy se completa con el símbolo de DefiLlama).
