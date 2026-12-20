import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";

type TextKitEvent = {
  id?: string;
  type?: string;
  mode?: "test" | "live";
  data?: { from?: string; to?: string; body?: string; simulated?: boolean; message_id?: string };
};

function verifySignature(rawBody: Buffer, header: string, secret: string) {
  const parts = header.split(",").map(part => part.trim().split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  const seconds = Number(timestamp);
  if (!timestamp || !Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return signatures.some(signature => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const a = Buffer.from(signature, "hex");
    const b = Buffer.from(expected, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

const textkitWebhookRoutes: FastifyPluginAsync = async app => {
  // Keep raw JSON bytes for HMAC verification; this parser is scoped to this plugin.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (_request, body, done) => done(null, body));

  app.post("/", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const secret = process.env.TEXTKIT_WEBHOOK_SECRET;
    const signature = request.headers["textkit-signature"] ?? request.headers["dsms-signature"];
    if (!secret || typeof signature !== "string" || !Buffer.isBuffer(request.body) ||
      !verifySignature(request.body, signature, secret)) {
      return reply.code(401).send({ error: "INVALID_WEBHOOK_SIGNATURE" });
    }

    let event: TextKitEvent;
    try { event = JSON.parse(request.body.toString("utf8")) as TextKitEvent; }
    catch { return reply.code(400).send({ error: "INVALID_EVENT" }); }
    if (!event.id || !event.type) return reply.code(400).send({ error: "INVALID_EVENT" });

    // Sandbox events are recorded for integration testing only. They never trigger trading.
    if (event.type === "message.received" && event.data?.from) {
      const preferences = await app.prisma.userPreference.findMany({ select: { userId: true, settings: true } });
      const owner = preferences.find(row => {
        const root = row.settings && typeof row.settings === "object" ? row.settings as Record<string, any> : {};
        return root.sms?.phone === event.data?.from;
      });
      const priorEvent = await app.prisma.auditLog.findFirst({ where: { action: "SMS_INBOUND_RECEIVED", resourceId: event.id }, select: { id: true } });
      if (!priorEvent) await app.prisma.auditLog.create({
        data: {
          userId: owner?.userId ?? null,
          action: "SMS_INBOUND_RECEIVED",
          resource: "textkit_event",
          resourceId: event.id,
          metadata: {
            provider: "TextKit",
            eventType: event.type,
            mode: event.mode ?? "unknown",
            simulated: event.data.simulated === true,
            messageId: event.data.message_id ?? null,
            senderMatched: !!owner
          }
        }
      });
    }
    return reply.code(200).send({ received: true, eventId: event.id, simulated: event.data?.simulated === true });
  });
};

export default textkitWebhookRoutes;
