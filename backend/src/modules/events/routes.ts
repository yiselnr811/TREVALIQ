import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const paramsSchema = z.object({
  id: z.string().uuid()
});

const listSchema = z.object({
  type: z.enum([
    "PRICE",
    "BALANCE",
    "CONNECTION",
    "SECURITY",
    "SYSTEM"
  ]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0)
});

export default async function eventRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/events", async (request, reply) => {
    const parsed = listSchema.safeParse(request.query);

    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_QUERY" });
    }

    const { type, limit, offset } = parsed.data;

    const events = await app.prisma.event.findMany({
      where: {
        userId: request.user.sub,
        ...(type ? { type } : {})
      },
      select: {
        id: true,
        type: true,
        title: true,
        description: true,
        metadata: true,
        createdAt: true
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset
    });

    return { events, pagination: { limit, offset } };
  });

  app.get("/events/:id", async (request, reply) => {
    const parsed = paramsSchema.safeParse(request.params);

    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const event = await app.prisma.event.findFirst({
      where: {
        id: parsed.data.id,
        userId: request.user.sub
      },
      select: {
        id: true,
        type: true,
        title: true,
        description: true,
        metadata: true,
        createdAt: true
      }
    });

    if (!event) {
      return reply.code(404).send({ error: "EVENT_NOT_FOUND" });
    }

    return { event };
  });
}
