import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().min(1),
  CORS_ORIGIN: z.string().default("http://localhost:3000")
}).superRefine((data, ctx) => {
  if (Buffer.from(data.ENCRYPTION_KEY, "base64").length !== 32) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["ENCRYPTION_KEY"],
      message: "Debe ser una clave Base64 válida de 32 bytes."
    });
  }
});

const result = schema.safeParse(process.env);

if (!result.success) {
  console.error("Configuración inválida:", result.error.flatten().fieldErrors);
  throw new Error("No se puede iniciar TREVALIQ API: revisa las variables de entorno.");
}

export const env = result.data;
