# Pruebas CEX y DEX desde Android

1. Instala la APK de TREVALIQ y crea una cuenta o inicia sesión.
2. En CEX, crea en el exchange una API key con permiso de lectura únicamente. Deshabilita trading, retiros y transferencias. KuCoin puede requerir confirmar manualmente este alcance.
3. En TREVALIQ, selecciona el exchange, introduce API Key, API Secret y passphrase si corresponde, confirma la casilla de solo lectura y conecta.
4. Consulta balances, precios, posiciones y órdenes abiertas. TREVALIQ no envía órdenes.
5. En DEX, selecciona red y entorno, registra una dirección pública y pulsa Consultar ahora.
6. Nunca introduzcas frases semilla ni claves privadas.

La aplicación conserva únicamente el token de sesión en preferencias privadas del dispositivo. Las credenciales de exchange se transmiten por HTTPS y se cifran en el backend mediante CEX_MASTER_KEY.
