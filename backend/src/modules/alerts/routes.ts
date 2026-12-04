import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const paramsSchema = z.object({ id: z.string().uuid() });

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  asset: z.string().trim().min(1).max(40),
  condition: z.enum(["ABOVE", "BELOW", "CROSSES_ABOVE", "CROSSES_BELOW"]),
  threshold: z.coerce.number().finite().positive()
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  asset: z.string().trim().min(1).max(40).optional(),
  condition: z.enum(["ABOVE", "BELOW", "CROSSES_ABOVE", "CROSSES_BELOW"]).optional(),
  threshold: z.coerce.number().finite().positive().optional(),
  status: z.enum(["ACTIVE", "PAUSED", "DISABLED"]).optional()
}).refine(data => Object.keys(data).length > 0);

const listSchema = z.object({
  status: z.enum(["ACTIVE", "PAUSED", "TRIGGERED", "DISABLED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0)
});

export default async function alertRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/alerts", async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        details: parsed.error.flatten().fieldErrors
      });
    }

    const alert = await app.prisma.alert.create({
      data: {
        ...parsed.data,
        threshold: String(parsed.data.threshold),
        userId: request.user.sub
      }
    });

    return reply.code(201).send({ alert });
  });

  app.get("/alerts", async (request, reply) => {
    const parsed = listSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }

    const { status, limit, offset } = parsed.data;
    const alerts = await app.prisma.alert.findMany({
      where: {
        userId: request.user.sub,
        ...(status ? { status } : {})
      },
      select: {
        id: true,
        name: true,
        asset: true,
        condition: true,
        threshold: true,
        status: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset
    });

    return { alerts, pagination: { limit, offset } };
  });

  app.get("/alerts/:id", async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const alert = await app.prisma.alert.findFirst({
      where: {
        id: parsed.data.id,
        userId: request.user.sub
      }
    });

    if (!alert) {
      return reply.code(404).send({ error: "ALERT_NOT_FOUND" });
    }

    return { alert };
  });

  app.patch("/alerts/:id", async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    const body = updateSchema.safeParse(request.body);

    if (!params.success || !body.success) {
      return reply.code(400).send({ error: "VALIDATION_ERROR" });
    }

    const data = {
      ...body.data,
      ...(body.data.threshold !== undefined
        ? { threshold: String(body.data.threshold) }
        : {})
    };

    const result = await app.prisma.alert.updateMany({
      where: {
        id: params.data.id,
        userId: request.user.sub
      },
      data
    });

    if (!result.count) {
      return reply.code(404).send({ error: "ALERT_NOT_FOUND" });
    }

    const alert = await app.prisma.alert.findFirst({
      where: {
        id: params.data.id,
        userId: request.user.sub
      }
    });

    return { alert };
  });

  app.delete("/alerts/:id", async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const result = await app.prisma.alert.deleteMany({
      where: {
        id: parsed.data.id,
        userId: request.user.sub
      }
    });

    if (!result.count) {
      return reply.code(404).send({ error: "ALERT_NOT_FOUND" });
    }

    return { message: "Alerta eliminada" };
  });
}
