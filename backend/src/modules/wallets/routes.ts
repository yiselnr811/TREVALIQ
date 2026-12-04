import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const walletSchema = z.object({
  name: z.string().trim().min(2).max(80),
  address: z.string().trim().min(10).max(200),
  network: z.string().trim().min(2).max(40)
});

export default async function walletRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/wallets", async (request, reply) => {
    const parsed = walletSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        details: parsed.error.flatten().fieldErrors
      });
    }

    const wallet = await app.prisma.wallet.create({
      data: {
        ...parsed.data,
        userId: request.user.sub
      }
    });

    return reply.code(201).send({ wallet });
  });

  app.get("/wallets", async request => {
    const wallets = await app.prisma.wallet.findMany({
      where: { userId: request.user.sub },
      select: {
        id: true,
        name: true,
        address: true,
        network: true,
        createdAt: true
      },
      orderBy: { createdAt: "desc" }
    });

    return { wallets };
  });

  app.delete("/wallets/:id", async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);

    if (!params.success) {
      return reply.code(400).send({ error: "INVALID_ID" });
    }

    const result = await app.prisma.wallet.deleteMany({
      where: {
        id: params.data.id,
        userId: request.user.sub
      }
    });

    if (!result.count) {
      return reply.code(404).send({ error: "WALLET_NOT_FOUND" });
    }

    return { message: "Wallet eliminada" };
  });
}
