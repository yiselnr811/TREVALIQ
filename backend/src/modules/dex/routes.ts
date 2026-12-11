import type { FastifyPluginAsync } from "fastify";
import { requireAuth } from "../../security/require-auth";
import { WatchService } from "../../trading/dex/service";
import { PrismaWatchStore } from "../../trading/dex/prisma-store";
import { HyperliquidReadService } from "../../trading/dex/hyperliquid";

const routes: FastifyPluginAsync = async (app) => {
  const store = new PrismaWatchStore((app as any).prisma);
  const service = new WatchService(store);
  const hyperliquid = new HyperliquidReadService();
  const uid = (req: any) => req.user?.sub;

  app.get("/hyperliquid/markets", { preHandler: requireAuth }, async (_req, reply) => {
    try { return { data: await hyperliquid.markets() }; }
    catch (e: any) {
      return reply.code(e.code === "RATE_LIMIT" ? 429 : 502).send({
        error: e.toPublic?.() ?? { message: "Error consultando mercados Hyperliquid" }
      });
    }
  });

  app.get("/hyperliquid/account/:address", { preHandler: requireAuth }, async (req: any, reply) => {
    try { return { data: await hyperliquid.account(req.params.address) }; }
    catch (e: any) {
      return reply.code(e.code === "INVALID_ADDRESS" ? 400 : e.code === "RATE_LIMIT" ? 429 : 502).send({
        error: e.toPublic?.() ?? { message: "Error consultando cuenta Hyperliquid" }
      });
    }
  });

  app.get("/hyperliquid/fills/:address", { preHandler: requireAuth }, async (req: any, reply) => {
    try { return { data: await hyperliquid.fills(req.params.address) }; }
    catch (e: any) {
      return reply.code(e.code === "INVALID_ADDRESS" ? 400 : e.code === "RATE_LIMIT" ? 429 : 502).send({
        error: e.toPublic?.() ?? { message: "Error consultando historial Hyperliquid" }
      });
    }
  });

  app.post("/watches", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const b = req.body ?? {};
      if (!b.chain || !b.address) {
        return reply.code(400).send({ error: "chain y address pública son obligatorios" });
      }
      const record = await service.register(uid(req), {
        chain: b.chain, network: b.network, address: b.address, label: b.label,
        tokens: b.tokens ?? [], contracts: b.contracts ?? []
      });
      return reply.code(201).send(record);
    } catch (e: any) {
      return reply.code(400).send({
        error: e.toPublic?.() ?? { message: e.message ?? "No se pudo registrar la wallet" }
      });
    }
  });

  app.get("/watches", { preHandler: requireAuth }, async (req: any) => store.listByUser(uid(req)));

  app.delete("/watches/:id", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const record = await store.get(req.params.id);
      if (!record || record.userId !== uid(req)) return reply.code(404).send({ error: "Wallet no encontrada" });
      await service.remove(req.params.id, uid(req));
      return reply.code(204).send();
    } catch (e: any) {
      return reply.code(400).send({ error: e.message });
    }
  });

  app.post("/watches/:id/poll", { preHandler: requireAuth }, async (req: any, reply) => {
    const record = await store.get(req.params.id);
    if (!record || record.userId !== uid(req)) return reply.code(404).send({ error: "Wallet no encontrada" });
    try {
      const events = await service.poll(req.params.id);
      return { watch: await store.get(req.params.id), events };
    } catch (e: any) {
      return reply.code(502).send({
        error: e.toPublic?.() ?? { message: e.message ?? "Error de supervisión DEX" }
      });
    }
  });
};

export default routes;
