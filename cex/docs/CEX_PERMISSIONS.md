# TREVALIQ by YEMG — Fase 3: Permisos y seguridad CEX

## Regla de oro
Solo **lectura**. TREVALIQ rechaza cualquier API Key con trading, retiro o transferencia
(`UNSAFE_PERMISSIONS`) y no guarda nada si eso ocurre. No hay ningún método de trading en el código:
`HttpClient` solo expone `get()`.

## Cómo crear la key en cada exchange
| Exchange | Marcar | NO marcar | Datos extra |
|---|---|---|---|
| Binance | Enable Reading | Spot/Margin/Futures Trading, Withdrawals, Internal/Universal Transfer | Restringir a la IP del backend |
| Bybit | Read-Only | Cualquier permiso de escritura/trading/wallet | Restringir IP |
| OKX | Read only | Trade, Withdraw | **Passphrase obligatoria**; restringir IP |
| KuCoin | General (solo lectura) | Spot/Futures/Margin Trade, Transfer, Withdrawal | **Passphrase obligatoria**; restringir IP |

## Verificación de permisos
- Binance (`/sapi/v1/account/apiRestrictions`), Bybit (`/v5/user/query-api`), OKX (`/api/v5/account/config`): verificados automáticamente.
- KuCoin: la key no puede consultar sus propios permisos. El usuario debe confirmar (`attestReadOnly: true`). No se prueban endpoints de trading para "averiguarlo".
- Sandbox de Binance no expone `apiRestrictions`: se usa `/api/v3/account` (`verified=false`).

## Entornos de prueba
Binance testnet (`testnet.binance.vision`), Bybit testnet (`api-testnet.bybit.com`), OKX demo (cabecera `x-simulated-trading: 1`, keys demo). KuCoin: sin sandbox spot → solo mocks.

## Manejo de credenciales
- Cifrado AES-256-GCM, clave maestra `CEX_MASTER_KEY` (32 bytes base64) solo como variable secreta en Render.
- AAD = id de conexión. La APK nunca recibe ni envía credenciales a terceros: solo habla con el backend por HTTPS.
- Nunca registrar headers, query firmada ni cuerpo de credenciales en logs.
- Revocar = borrar el registro cifrado; el usuario además debe eliminar la key en el exchange.

## Límites de API y errores
Token bucket por conexión (Binance 10/s, Bybit 10/s, OKX 5/s, KuCoin 5/s: conservador), reintentos con backoff, respeto de `Retry-After`.
Códigos: `AUTH`, `PERMISSION` (incluye IP no autorizada), `UNSAFE_PERMISSIONS`, `RATE_LIMIT`, `REGION`, `NETWORK`, `UNSUPPORTED`, `EXCHANGE`.
Desconexión: 3 fallos de red consecutivos → `disconnected`; AUTH/PERMISSION → `permission_error`.

## Disponibilidad regional (verificar ANTES de activar por país)
Binance.com, Bybit y OKX restringen varias jurisdicciones (p. ej. EE. UU.); algunas tienen sitio local aparte (Binance.US, OKX US) con otras APIs. El backend de Render también cuenta: HTTP 451/403 geográfico → `REGION`. Confirmar términos vigentes de cada exchange para el país de tus usuarios.

## Pendiente de verificar contra la documentación vigente
Nombres exactos de permisos de transferencia/retiro de Bybit (se detectan por texto), endpoints de órdenes de KuCoin (HF vs clásico), y posiciones de futuros de Binance/KuCoin (hosts distintos, fase posterior).
