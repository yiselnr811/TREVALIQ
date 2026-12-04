import type { FastifyReply, FastifyRequest } from "fastify";

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    await request.jwtVerify();

    const user = await request.server.prisma.user.findFirst({
      where: {
        id: request.user.sub,
        isActive: true
      },
      select: { id: true }
    });

    if (!user) {
      return reply.code(401).send({
        error: "UNAUTHORIZED",
        message: "Usuario no disponible"
      });
    }
  } catch {
    return reply.code(401).send({
      error: "UNAUTHORIZED",
      message: "Autenticación requerida"
    });
  }
}
