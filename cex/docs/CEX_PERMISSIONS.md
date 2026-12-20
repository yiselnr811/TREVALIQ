# Permisos CEX para TREVALIQ

TREVALIQ admite consulta y envío de órdenes reales en los exchanges integrados. La API Key debe permitir trading en los productos que se usarán, pero nunca retiros ni transferencias.

## Permisos requeridos por exchange

| Exchange | Permiso que debe estar activo | Permisos que deben estar desactivados |
|---|---|---|
| Binance | Reading + Spot Trading y/o USD-M Futures según uso | Withdrawals, Internal Transfer, Universal Transfer |
| Bybit | Read-Write para trading Spot y/o Derivatives | Withdrawals y transferencias de activos |
| OKX | Read + Trade | Withdraw |
| KuCoin | General + Spot Trading y/o Futures Trading según uso | Transfer, Withdrawal |
| MEXC | Permisos de lectura y trading Spot/Futures según uso | Withdrawal y transferencias |
| WEEX | Permisos de lectura y trading Spot/Contract según uso | Withdrawal y transferencias |

Crea una API Key exclusiva para TREVALIQ, restringe IP cuando el exchange lo permita y activa solo los productos que realmente usarás. Nunca habilites retiros ni transferencias.

## Verificación de permisos

Algunos exchanges no exponen todos los permisos de escritura mediante su endpoint de cuenta. En esos casos TREVALIQ conserva por separado la confirmación explícita del usuario (tradingAuthorized) y marca la inspección del exchange como no verificada. Esa confirmación no demuestra que el exchange haya habilitado el permiso: el propio exchange puede rechazar una orden.

KuCoin, MEXC y WEEX pueden no permitir una verificación completa de todos los permisos. No se envían órdenes de prueba automáticamente para inferir permisos.

## Capacidades y límites actuales

- Spot: creación y cancelación de órdenes donde el adaptador lo implementa.
- Futuros/perpetuos: apertura/cierre de posiciones donde el adaptador lo implementa.
- Binance: USD-M Futures; no COIN-M.
- MEXC y WEEX: la consulta de órdenes abiertas de contratos todavía puede no estar disponible aunque exista envío/cancelación.
- Algunas opciones avanzadas (por ejemplo TP/SL) dependen del exchange y pueden ser rechazadas si no están implementadas para ese producto.
- La aceptación de una orden no garantiza que se haya ejecutado; comprueba su estado en el exchange.

## Pruebas

Usa primero entornos demo/testnet cuando el exchange los ofrezca. No uses fondos reales para probar una integración no validada. KuCoin y algunos productos pueden no disponer de sandbox equivalente.
