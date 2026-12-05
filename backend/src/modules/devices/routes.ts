import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const deviceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  deviceKey: z.string().min(16).max(200),
  platform: z.enum(["ANDROID", "IOS", "WEB", "OTHER"])
});

export default async function deviceRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/devices", async (request, reply) => {
    const parsed = deviceSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        details: parsed.error.flatten().fieldErrors
      });
    }

    const userId = request.user.sub;

    const device = await app.prisma.device.upsert({
      where: {
        userId_deviceKey: {
          userId,
          deviceKey: parsed.data.deviceKey
        }
      },
      create: {
        ...parsed.data,
        userId,
        lastSeenAt: new Date()
      },
      update: {
        name: parsed.data.name,
        platform: parsed.data.platform,
        lastSeenAt: new Date()
      },
      select: {
        id: true,
        name: true,
        platform: true,
        lastSeenAt: true,
        createdAt: true
      }
    });

    return reply.code(201).send({ device });
  });

  app.get("/devices", async request => {
    const devices = await app.prisma.device.findMany({
      where: { userId: request.user.sub },
      select: {
        id: true,
        name: true,
        platform: true,
        lastSeenAt: true,
        createdAt: true
      },
      orderBy: { createdAt: "desc" }
    });

    return { devices };
  });

  app.delete("/devices/:id", async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);

    if (!params.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const result = await app.prisma.device.deleteMany({
      where: {
        id: params.data.id,
        userId: request.user.sub
      }
    });

    if (result.count === 0) {
      return reply.code(404).send({ error: "DEVICE_NOT_FOUND" });
    }

    return { message: "Dispositivo eliminado" };
  });
}
