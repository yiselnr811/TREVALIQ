import type { FastifyReply, FastifyRequest } from "fastify";

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({
      error: "UNAUTHORIZED",
      message: "Autenticación requerida"
    });
  }

  try {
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
  } catch (error) {
    request.log.error({ err: error }, "Authentication database check failed");

    return reply.code(503).send({
      error: "SERVICE_UNAVAILABLE",
      message: "Servicio temporalmente no disponible"
    });
  }
}
