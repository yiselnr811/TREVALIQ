import { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";
import { activeSmsProvider, sendUserSms, smsConfiguration, smsProviderConfigured } from "../../notifications/sms";

const settingsSchema = z.object({
  enabled: z.boolean(),
  phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Usa formato internacional E.164, por ejemplo +15551234567"),
  events: z.object({ cex: z.boolean(), dex: z.boolean() })
});

const operationSchema = z.object({
  exchange: z.enum(["hyperliquid", "sodex"]),
  product: z.enum(["spot", "perps"]),
  network: z.enum(["mainnet", "testnet"]),
  action: z.string().trim().min(3).max(40),
  symbol: z.string().trim().min(1).max(40),
  status: z.string().trim().min(2).max(40),
  reference: z.string().trim().max(100).optional()
});

export default async function notificationRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/sms/settings", async request => ({
    settings: await smsConfiguration(app.prisma, request.user.sub),
    providerConfigured: smsProviderConfigured(),
    provider: activeSmsProvider()
  }));

  app.put("/sms/settings", async (request, reply) => {
    const parsed = settingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({
      error: "INVALID_SMS_SETTINGS",
      message: parsed.error.issues.map(x => x.message).join(" ")
    });
    const current = await app.prisma.userPreference.findUnique({
      where: { userId: request.user.sub }, select: { settings: true }
    });
    const root = current?.settings && typeof current.settings === "object"
      ? current.settings as Record<string, unknown> : {};
    const settings = { ...root, sms: parsed.data } as Prisma.InputJsonValue;
    await app.prisma.userPreference.upsert({
      where: { userId: request.user.sub },
      create: { userId: request.user.sub, settings },
      update: { settings }
    });
    return {
      settings: parsed.data,
      providerConfigured: smsProviderConfigured(),
      provider: "Twilio"
    };
  });

  app.post("/sms/test", { config: { rateLimit: { max: 2, timeWindow: "5 minutes" } } }, async (request, reply) => {
    const settings = await smsConfiguration(app.prisma, request.user.sub);
    if (!settings.enabled || !settings.phone) return reply.code(400).send({
      error: "SMS_NOT_ENABLED", message: "Guarda y activa las notificaciones SMS con un teléfono válido antes de enviar la prueba."
    });
    try {
      const result = await sendUserSms(app.prisma, request.user.sub,
        "TREVALIQ: prueba de notificaciones SMS. Tu número está configurado para recibir avisos de operaciones.", "test");
      if (!result.sent) return reply.code(503).send({ error: "SMS_NOT_SENT", reason: result.reason });
      return { sent: true, provider: result.provider ?? activeSmsProvider(), status: result.status, simulated: result.simulated === true };
    } catch {
      return reply.code(502).send({ error: "SMS_PROVIDER_ERROR", message: "El proveedor SMS no pudo aceptar el mensaje de prueba. Revisa la configuración en Render." });
    }
  });

  // The Android client reports DEX operations after the local wallet signature/broadcast succeeds.
  app.post("/sms/operation", { config: { rateLimit: { max: 20, timeWindow: "5 minutes" } } }, async (request, reply) => {
    const parsed = operationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "INVALID_OPERATION_EVENT" });
    const event = parsed.data;
    const message = [
      "TREVALIQ · Operación DEX",
      "Protocolo: " + event.exchange.toUpperCase(),
      "Producto: " + (event.product === "spot" ? "Spot" : "Perpetuos"),
      "Red: " + event.network.toUpperCase(),
      "Acción: " + event.action,
      "Mercado: " + event.symbol,
      "Estado informado: " + event.status,
      event.reference ? "Referencia: " + event.reference : ""
    ].filter(Boolean).join("\n");
    try {
      const result = await sendUserSms(app.prisma, request.user.sub, message, "dex");
      return { notification: result };
    } catch {
      request.log.warn({ userId: request.user.sub }, "DEX SMS notification failed");
      return reply.code(502).send({ error: "SMS_PROVIDER_ERROR", message: "La operación fue comunicada al servidor, pero no se pudo enviar el SMS." });
    }
  });
}
