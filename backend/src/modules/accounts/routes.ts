import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["CEX", "DEX", "MANUAL"]),
  exchange: z.string().trim().max(80).optional()
});

export default async function accountRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/accounts", async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        details: parsed.error.flatten().fieldErrors
      });
    }

    const account = await app.prisma.tradingAccount.create({
      data: {
        ...parsed.data,
        userId: request.user.sub
      }
    });

    return reply.code(201).send({ account });
  });

  app.get("/accounts", async request => {
    const accounts = await app.prisma.tradingAccount.findMany({
      where: { userId: request.user.sub },
      select: {
        id: true,
        name: true,
        type: true,
        exchange: true,
        isActive: true,
        createdAt: true
      },
      orderBy: { createdAt: "desc" }
    });

    return { accounts };
  });

  app.patch("/accounts/:id", async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    const body = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      isActive: z.boolean().optional()
    }).refine(data => Object.keys(data).length > 0).safeParse(request.body);

    if (!params.success || !body.success) {
      return reply.code(400).send({ error: "VALIDATION_ERROR" });
    }

    const result = await app.prisma.tradingAccount.updateMany({
      where: {
        id: params.data.id,
        userId: request.user.sub
      },
      data: body.data
    });

    if (!result.count) {
      return reply.code(404).send({ error: "ACCOUNT_NOT_FOUND" });
    }

    const account = await app.prisma.tradingAccount.findFirst({
      where: {
        id: params.data.id,
        userId: request.user.sub
      },
      select: {
        id: true,
        name: true,
        type: true,
        exchange: true,
        isActive: true,
        updatedAt: true
      }
    });

    return { account };
  });

  app.delete("/accounts/:id", async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);

    if (!params.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const result = await app.prisma.tradingAccount.deleteMany({
      where: {
        id: params.data.id,
        userId: request.user.sub
      }
    });

    if (!result.count) {
      return reply.code(404).send({ error: "ACCOUNT_NOT_FOUND" });
    }

    return { message: "Cuenta eliminada" };
  });
}
