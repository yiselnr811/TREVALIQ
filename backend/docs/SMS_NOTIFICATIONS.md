# Notificaciones SMS desde Render

TREVALIQ usa Twilio Programmable Messaging para enviar alertas transaccionales desde el backend alojado en Render. Las credenciales nunca se incluyen en la APK ni se guardan en la base de datos.

## Variables privadas del servicio Render

Configura en el servicio trevaliq-api-0con estas variables:

- TWILIO_ACCOUNT_SID: Account SID de Twilio.
- TWILIO_AUTH_TOKEN: Auth Token privado de Twilio.
- TWILIO_FROM_NUMBER: número remitente de Twilio en formato E.164.

Alternativamente, usa TWILIO_MESSAGING_SERVICE_SID en lugar de TWILIO_FROM_NUMBER si ya tienes un Messaging Service con remitentes configurados.

No guardes estos valores en GitHub ni en el código. Después de agregarlos, Render debe completar un nuevo deploy.

## Configuración desde TREVALIQ

1. Abre la sección SMS.
2. Escribe el teléfono destino en formato internacional E.164, por ejemplo +15551234567.
3. Activa las alertas CEX y/o DEX.
4. Guarda y solicita un SMS de prueba.

La cuenta de prueba de Twilio exige verificar previamente el teléfono de destino. El envío está sujeto a cobertura, registro y reglas del operador/país.

## Alcance actual de los avisos

- CEX: orden Spot o de futuros aceptada por el exchange, cancelación de orden y cambio de apalancamiento.
- DEX: la app informa al backend después de recibir una respuesta aceptada de Hyperliquid o SoDEX, y después de solicitar una cancelación.
- Un aviso de aceptación no equivale a una ejecución completa ni confirma un fill. Para avisar fills reales hace falta supervisión continua del estado de órdenes en cada exchange.
