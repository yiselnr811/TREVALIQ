import { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../security/require-auth";

const preferencesSchema = z.record(z.string(), z.unknown());

export default async function userRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/users/me", async request => {
    const user = await app.prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
        preference: {
          select: { settings: true, updatedAt: true }
        }
      }
    });

    return { user };
  });

  app.get("/users/me/preferences", async request => {
    const preference = await app.prisma.userPreference.findUnique({
      where: { userId: request.user.sub }
    });

    return {
      settings: preference?.settings ?? {}
    };
  });

  app.put("/users/me/preferences", async (request, reply) => {
    const parsed = preferencesSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: "INVALID_PREFERENCES" });
    }

    const preference = await app.prisma.userPreference.upsert({
      where: { userId: request.user.sub },
      create: {
        userId: request.user.sub,
        settings: parsed.data as Prisma.InputJsonValue
      },
      update: {
        settings: parsed.data as Prisma.InputJsonValue
      }
    });

    return { settings: preference.settings };
  });
}
