import type { FastifyInstance } from "fastify";
import argon2 from "argon2";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  name: z.string().trim().min(2).max(80).optional()
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(40).max(200)
});

const REFRESH_DAYS = 30;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function createRefreshToken() {
  return randomBytes(48).toString("base64url");
}

function refreshExpiry() {
  return new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
}

function publicUser(user: {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt
  };
}

async function issueSession(app: FastifyInstance, userId: string) {
  const refreshToken = createRefreshToken();

  await app.prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiry()
    }
  });

  const accessToken = app.jwt.sign({ sub: userId });

  return {
    accessToken,
    refreshToken,
    tokenType: "Bearer",
    expiresIn: 900
  };
}

export default async function authRoutes(app: FastifyInstance) {
  app.post("/auth/register", {
    config: { rateLimit: { max: 5, timeWindow: "1 minute" } }
  }, async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: parsed.error.issues.map(issue => { const field = issue.path.join("."); if (field === "password") return "La contraseña debe tener entre 12 y 128 caracteres."; if (field === "name") return "El nombre debe tener entre 2 y 80 caracteres."; if (field === "email") return "Introduce un correo electrónico válido."; return "Revisa los datos de registro."; }).join(" "),
        details: parsed.error.flatten().fieldErrors
      });
    }

    const email = parsed.data.email.trim().toLowerCase();

    const passwordHash = await argon2.hash(parsed.data.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1
    });

    try {
      const user = await app.prisma.user.create({
        data: {
          email,
          passwordHash,
          name: parsed.data.name
        },
        select: {
          id: true,
          email: true,
          name: true,
          createdAt: true
        }
      });

      const session = await issueSession(app, user.id);

      await app.prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "USER_REGISTERED",
          resource: "user"
        }
      });

      return reply.code(201).send({
        user,
        ...session
      });
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        return reply.code(409).send({
          error: "EMAIL_ALREADY_REGISTERED",
          message: "Este correo ya está registrado"
        });
      }

      throw error;
    }
  });

  app.post("/auth/login", {
    config: { rateLimit: { max: 5, timeWindow: "1 minute" } }
  }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Credenciales inválidas"
      });
    }

    const email = parsed.data.email.trim().toLowerCase();

    const user = await app.prisma.user.findUnique({
      where: { email }
    });

    if (!user || !user.isActive) {
      return reply.code(401).send({
        error: "INVALID_CREDENTIALS",
        message: "Correo o contraseña incorrectos"
      });
    }

    const validPassword = await argon2.verify(
      user.passwordHash,
      parsed.data.password
    );

    if (!validPassword) {
      return reply.code(401).send({
        error: "INVALID_CREDENTIALS",
        message: "Correo o contraseña incorrectos"
      });
    }

    const session = await issueSession(app, user.id);

    await app.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "USER_LOGIN",
        resource: "user"
      }
    });

    return reply.send({
      user: publicUser(user),
      ...session
    });
  });

  app.post("/auth/refresh", {
    config: { rateLimit: { max: 10, timeWindow: "1 minute" } }
  }, async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "INVALID_REFRESH_TOKEN",
        message: "Token de renovación inválido"
      });
    }

    const tokenHash = hashToken(parsed.data.refreshToken);
    const newRefreshToken = createRefreshToken();
    const newHash = hashToken(newRefreshToken);
    const now = new Date();

    const result = await app.prisma.$transaction(async tx => {
      const current = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true }
      });

      if (
        !current ||
        current.revokedAt ||
        current.expiresAt <= now ||
        !current.user.isActive
      ) {
        return null;
      }

      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: current.id,
          revokedAt: null
        },
        data: { revokedAt: now }
      });

      if (revoked.count !== 1) {
        return null;
      }

      await tx.refreshToken.create({
        data: {
          userId: current.userId,
          tokenHash: newHash,
          expiresAt: refreshExpiry()
        }
      });

      return {
        userId: current.userId,
        user: current.user
      };
    });

    if (!result) {
      return reply.code(401).send({
        error: "INVALID_REFRESH_TOKEN",
        message: "La sesión expiró o ya fue renovada"
      });
    }

    return reply.send({
      accessToken: app.jwt.sign({ sub: result.userId }),
      refreshToken: newRefreshToken,
      tokenType: "Bearer",
      expiresIn: 900
    });
  });

  app.post("/auth/logout", async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: "INVALID_REFRESH_TOKEN",
        message: "Token inválido"
      });
    }

    await app.prisma.refreshToken.updateMany({
      where: {
        tokenHash: hashToken(parsed.data.refreshToken),
        revokedAt: null
      },
      data: {
        revokedAt: new Date()
      }
    });

    return reply.send({
      message: "Sesión cerrada correctamente"
    });
  });

  app.get("/auth/me", async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({
        error: "UNAUTHORIZED",
        message: "Autenticación requerida"
      });
    }

    const user = await app.prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
        isActive: true
      }
    });

    if (!user || !user.isActive) {
      return reply.code(401).send({
        error: "UNAUTHORIZED",
        message: "Usuario no disponible"
      });
    }

    return reply.send({ user });
  });
}
