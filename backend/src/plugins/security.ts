import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import { env } from "../config/env";

export async function registerSecurity(app: FastifyInstance) {
  await app.register(helmet);

  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(",").map(value => value.trim()),
    credentials: true
  });

  await app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute"
  });

  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: {
      expiresIn: "15m"
    }
  });
}
