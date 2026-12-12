import type { FastifyPluginAsync } from "fastify";
import { requireAuth } from "../../security/require-auth";
import { CexService, toPublic } from "../../trading/cex/service";
import { Vault } from "../../trading/cex/vault";
import { PrismaCexStore } from "../../trading/cex/prisma-store";

const routes: FastifyPluginAsync = async (app) => {
  const store = new PrismaCexStore((app as any).prisma);
  const service = () => {
    if (!process.env.CEX_MASTER_KEY) {
      throw Object.assign(new Error("CEX_MASTER_KEY no configurada en Render"), { statusCode: 503 });
    }
    return new CexService(store, new Vault());
  };
  const uid = (req: any) => req.user?.sub;

  app.post("/connections", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const b = req.body ?? {};
      if (!b.exchange || !b.apiKey || !b.apiSecret) {
        return reply.code(400).send({ error: "exchange, apiKey y apiSecret son obligatorios" });
      }
      const record = await service().connect(
        uid(req), b.exchange,
        { apiKey: b.apiKey, apiSecret: b.apiSecret, passphrase: b.passphrase },
        { sandbox: !!b.sandbox, attestReadOnly: !!b.attestReadOnly, attestTrading: !!b.attestTrading }
      );
      return reply.code(201).send(toPublic(record));
    } catch (e: any) {
      return reply.code(e.statusCode ?? 400).send({
        error: e.toPublic?.() ?? { message: e.message ?? "No se pudo conectar" }
      });
    }
  });

  app.get("/connections", { preHandler: requireAuth }, async (req: any) => {
    const rows = await store.listAll();
    return rows.filter(r => r.userId === uid(req)).map(toPublic);
  });

  app.delete("/connections/:id", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      await service().revoke(req.params.id, uid(req));
      return reply.code(204).send();
    } catch (e: any) {
      return reply.code(e.statusCode ?? 404).send({ error: e.message });
    }
  });


  app.post("/connections/:id/orders", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const b=req.body??{};
      if(b.confirmLive!==true) return reply.code(400).send({error:{message:"Se requiere confirmLive=true para órdenes reales."}});
      if(!b.symbol||!['buy','sell'].includes(String(b.side).toLowerCase())||!['market','limit'].includes(String(b.type).toLowerCase())||!Number.isFinite(Number(b.quantity))||Number(b.quantity)<=0||!b.clientOrderId)
        return reply.code(400).send({error:{message:"Parámetros de orden inválidos."}});
      if(String(b.type).toLowerCase()==='limit'&&(!Number.isFinite(Number(b.price))||Number(b.price)<=0))
        return reply.code(400).send({error:{message:"Una orden LIMIT requiere precio positivo."}});
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.placeSpotOrder!=='function') return reply.code(501).send({error:{message:"Este exchange no tiene ejecución Spot implementada todavía."}});
      const result=await adapter.placeSpotOrder({symbol:String(b.symbol).toUpperCase(),side:String(b.side).toLowerCase(),type:String(b.type).toLowerCase(),quantity:Number(b.quantity),price:b.price===undefined?undefined:Number(b.price),clientOrderId:String(b.clientOrderId)});
      return reply.code(201).send({data:result,live:true});
    } catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error al enviar orden"}});}
  });

  app.delete("/connections/:id/orders/:orderId", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const symbol=String(req.query?.symbol??"").toUpperCase();
      if(!symbol) return reply.code(400).send({error:{message:"El parámetro symbol es obligatorio."}});
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.cancelSpotOrder!=='function') return reply.code(501).send({error:{message:"Cancelación Spot no implementada para este exchange."}});
      return {data:await adapter.cancelSpotOrder(symbol,String(req.params.orderId)),live:true};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error cancelando orden"}});}
  });
\n  const readMethods: Record<string, string> = {
    balances: "getBalances",
    prices: "getPrices",
    positions: "getPositions",
    orders: "getOpenOrders",
    history: "getOrderHistory"
  };

  for (const [path, method] of Object.entries(readMethods)) {
    app.get(`/connections/:id/${path}`, { preHandler: requireAuth }, async (req: any, reply) => {
      try {
        const adapter: any = await service().adapter(req.params.id, uid(req));
        const result = path === "history"
          ? await adapter[method]({ symbol: req.query?.symbol, limit: Number(req.query?.limit ?? 50) })
          : path === "orders"
            ? await adapter[method](req.query?.symbol)
            : path === "prices"
              ? await adapter[method](req.query?.symbols ? String(req.query.symbols).split(",") : undefined)
              : await adapter[method]();
        return { data: result };
      } catch (e: any) {
        return reply.code(e.statusCode ?? 400).send({
          error: e.toPublic?.() ?? { message: e.message ?? "Error CEX" }
        });
      }
    });
  }
};

export default routes;
