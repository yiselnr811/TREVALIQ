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

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, "Request failed");

    const statusCode =
      error.statusCode && error.statusCode >= 400
        ? error.statusCode
        : 500;

    return reply.code(statusCode).send({
      error: statusCode === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
      message: statusCode === 500
        ? "Error interno del servidor"
        : error.message
    });
  });

  return app;
}
