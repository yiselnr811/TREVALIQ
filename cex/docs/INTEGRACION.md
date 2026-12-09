# Integración con Render y Android
Variables en Render: `CEX_MASTER_KEY` (secret). Usar plan con **IP de salida estática** o documentar las IP salientes de Render para la whitelist del exchange.

Endpoints sugeridos (autenticados por usuario TREVALIQ):
- POST   /cex/connections        {exchange, apiKey, apiSecret, passphrase?, sandbox?, attestReadOnly?}
- GET    /cex/connections        → lista (toPublic)
- DELETE /cex/connections/:id    → revoke
- GET    /cex/connections/:id/{balances|prices|positions|orders|history}
- Cron cada 5 min: service.healthCheck(id) → alimenta el motor de alertas con eventos genéricos
  (connection.disconnected, connection.permission_error); el motor NO conoce lógica de ningún exchange.

Android: pantalla "Conectar exchange" envía por HTTPS al backend, no guarda la secret en el dispositivo, y muestra solo `toPublic`.
