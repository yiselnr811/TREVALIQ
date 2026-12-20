import dexRoutes from "./modules/dex/routes";
import cexRoutes from "./modules/cex/routes";
import Fastify from "fastify";
import databasePlugin from "./plugins/database";
import { registerSecurity } from "./plugins/security";
import authRoutes from "./modules/auth/routes";
import userRoutes from "./modules/users/routes";
import walletRoutes from "./modules/wallets/routes";
import accountRoutes from "./modules/accounts/routes";
import deviceRoutes from "./modules/devices/routes";
import alertRoutes from "./modules/alerts/routes";
import eventRoutes from "./modules/events/routes";
import notificationRoutes from "./modules/notifications/routes";
import textkitWebhookRoutes from "./modules/webhooks/textkit";

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === "production" ? "info" : "debug",
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "password",
        "token",
        "apiSecret",
        "secret"
      ]
    },
    trustProxy: true
  });

  await registerSecurity(app);
  await app.register(databasePlugin);
  await app.register(authRoutes);
  await app.register(deviceRoutes);
  await app.register(accountRoutes);
  await app.register(walletRoutes);
  await app.register(userRoutes);
  await app.register(alertRoutes);
  await app.register(eventRoutes);
  await app.register(notificationRoutes, { prefix: "/notifications" });
  await app.register(textkitWebhookRoutes, { prefix: "/webhooks/textkit" });

  app.get("/", async () => ({
    service: "TREVALIQ API",
    status: "online",
    message: "API disponible",
    endpoints: {
      health: "/health",
      database: "/health/database"
    }
  }));

  app.get("/health", async () => ({
    status: "ok",
    service: "TREVALIQ API",
    timestamp: new Date().toISOString()
  }));

  app.get("/health/database", async (_request, reply) => {
    try {
      await app.prisma.$queryRaw`SELECT 1`;

      return {
        status: "ok",
        database: "connected"
      };
    } catch {
      return reply.code(503).send({
        status: "error",
        database: "unavailable"
      });
    }
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: "NOT_FOUND",
      message: "Endpoint no encontrado"
    });
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    request.log.error({ err: error }, "Request failed");

    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400
        ? error.statusCode
        : 500;

    const message =
      error instanceof Error
        ? error.message
        : "Error desconocido";

    return reply.code(statusCode).send({
      error: statusCode === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
      message: statusCode === 500
        ? "Error interno del servidor"
        : message
    });
  });

  app.register(cexRoutes, { prefix: "/cex" });

  app.register(dexRoutes, { prefix: "/dex" });

  return app;
}
