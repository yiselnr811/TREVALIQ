# Pruebas CEX y DEX desde Android

1. Instala la APK de TREVALIQ y crea una cuenta o inicia sesión.
2. Para probar consultas, puedes usar una API Key de solo lectura. Para habilitar órdenes, crea una API Key exclusiva con lectura + trading Spot y/o Derivatives según el producto que usarás. Deshabilita siempre retiros y transferencias; restringe IP cuando sea posible.
3. En TREVALIQ, selecciona el exchange, introduce API Key, API Secret y passphrase si corresponde, confirma expresamente la autorización de trading real y conecta. Las conexiones antiguas sin autorización guardada deben revocarse y conectarse de nuevo.
4. Consulta balances, precios, posiciones y órdenes abiertas. TREVALIQ no envía órdenes.
5. En DEX, selecciona red y entorno, registra una dirección pública y pulsa Consultar ahora.
6. Nunca introduzcas frases semilla ni claves privadas.

La aplicación conserva únicamente el token de sesión en preferencias privadas del dispositivo. Las credenciales de exchange se transmiten por HTTPS y se cifran en el backend mediante CEX_MASTER_KEY.
