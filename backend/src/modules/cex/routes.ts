import type { FastifyPluginAsync } from "fastify";
import { requireAuth } from "../../security/require-auth";
import { CexService, toPublic } from "../../trading/cex/service";
import { Vault } from "../../trading/cex/vault";
import { PrismaCexStore } from "../../trading/cex/prisma-store";
import { sendUserSms } from "../../notifications/sms";

const routes: FastifyPluginAsync = async (app) => {
  const store = new PrismaCexStore((app as any).prisma);
  const service = () => {
    if (!process.env.CEX_MASTER_KEY) {
      throw Object.assign(new Error("CEX_MASTER_KEY no configurada en Render"), { statusCode: 503 });
    }
    return new CexService(store, new Vault());
  };
  const uid = (req: any) => req.user?.sub;
  const assertTrading = async (connectionId: string, userId: string) => {
    const record: any = await store.get(connectionId);
    if (!record || record.userId !== userId) throw Object.assign(new Error("Conexión CEX no encontrada."), { statusCode: 404 });
    if (record.tradingAuthorized !== true) throw Object.assign(new Error("Esta conexión no tiene autorización de trading guardada. Revócala y vuelve a conectarla confirmando trading; la API Key debe tener retiros y transferencias desactivados."), { statusCode: 403 });
    return record;
  };
  const sendTradeSms = async (req: any, userId: string, message: string) => {
    try { return await sendUserSms((app as any).prisma, userId, message, "cex"); }
    catch (error) { req.log.warn({ userId }, "CEX SMS notification failed"); return { sent: false, reason: "provider_error" }; }
  };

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
      const connection=await assertTrading(req.params.id,uid(req));
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.placeSpotOrder!=='function') return reply.code(501).send({error:{message:"Este exchange no tiene ejecución Spot implementada todavía."}});
      const result=await adapter.placeSpotOrder({symbol:String(b.symbol).toUpperCase(),side:String(b.side).toLowerCase(),type:String(b.type).toLowerCase(),quantity:Number(b.quantity),price:b.price===undefined?undefined:Number(b.price),clientOrderId:String(b.clientOrderId)});
      const notification=await sendTradeSms(req,uid(req),"TREVALIQ CEX · "+String(connection.exchange).toUpperCase()+" · "+String(b.symbol).toUpperCase()+" "+String(b.side).toUpperCase()+" · Spot · orden aceptada por el exchange · ID "+result.orderId);
      return reply.code(201).send({data:result,live:true,notification:{sms:notification}});
    } catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error al enviar orden"}});}
  });

  app.post("/connections/:id/contracts/orders", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const b=req.body??{};
      if(b.confirmLive!==true) return reply.code(400).send({error:{message:"Se requiere confirmLive=true para operar contratos reales."}});
      const side=String(b.side??'').toLowerCase(), positionSide=String(b.positionSide??'').toLowerCase(), type=String(b.type??'').toLowerCase();
      if(!b.symbol||!['buy','sell'].includes(side)||!['long','short'].includes(positionSide)||!['market','limit'].includes(type)||
        !Number.isFinite(Number(b.quantity))||Number(b.quantity)<=0||!Number.isInteger(Number(b.leverage))||Number(b.leverage)<1||
        !['isolated','cross'].includes(String(b.marginMode))||!b.clientOrderId)
        return reply.code(400).send({error:{message:"Parámetros de contrato inválidos."}});
      if(type==='limit'&&(!Number.isFinite(Number(b.price))||Number(b.price)<=0))
        return reply.code(400).send({error:{message:"Una orden LIMIT requiere precio positivo."}});
      for(const k of ['takeProfit','stopLoss']) if(b[k]!==undefined&&(!Number.isFinite(Number(b[k]))||Number(b[k])<=0))
        return reply.code(400).send({error:{message:k+" debe ser un precio positivo."}});
      const connection=await assertTrading(req.params.id,uid(req));
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.placeContractOrder!=='function') return reply.code(501).send({error:{message:"Futuros/Perpetuos no implementados para este exchange."}});
      if(typeof adapter.setContractLeverage==='function') await adapter.setContractLeverage(String(b.symbol).toUpperCase(),Number(b.leverage),b.marginMode);
      const result=await adapter.placeContractOrder({symbol:String(b.symbol).toUpperCase(),side,positionSide,type,quantity:Number(b.quantity),
        price:b.price===undefined?undefined:Number(b.price),leverage:Number(b.leverage),marginMode:b.marginMode,
        reduceOnly:b.reduceOnly===true,takeProfit:b.takeProfit===undefined?undefined:Number(b.takeProfit),
        stopLoss:b.stopLoss===undefined?undefined:Number(b.stopLoss),clientOrderId:String(b.clientOrderId),
        contractType:b.contractType==='delivery'?'delivery':'perpetual',positionMode:b.positionMode==='hedge'?'hedge':'one-way'});
      const notification=await sendTradeSms(req,uid(req),"TREVALIQ CEX · "+String(connection.exchange).toUpperCase()+" · "+String(b.symbol).toUpperCase()+" "+side.toUpperCase()+" "+positionSide.toUpperCase()+" · Perpetuos · orden aceptada · ID "+result.orderId);
      return reply.code(201).send({data:result,live:true,product:'perpetual',notification:{sms:notification}});
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error enviando orden de contrato"}});}
  });

  app.delete("/connections/:id/contracts/orders/:orderId", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const symbol=String(req.query?.symbol??"").toUpperCase();
      if(!symbol) return reply.code(400).send({error:{message:"El parámetro symbol es obligatorio."}});
      const connection=await assertTrading(req.params.id,uid(req));
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.cancelContractOrder!=='function') return reply.code(501).send({error:{message:"Cancelación de contratos no implementada."}});
      const result=await adapter.cancelContractOrder(symbol,String(req.params.orderId));
      const notification=await sendTradeSms(req,uid(req),"TREVALIQ CEX · "+String(connection.exchange).toUpperCase()+" · Cancelación de orden de futuros/perpetuos · "+symbol+" · ID "+String(req.params.orderId));
      return {data:result,live:true,notification:{sms:notification}};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error cancelando orden de contrato"}});}
  });

  app.get("/connections/:id/contracts/positions", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const adapter:any=await service().adapter(req.params.id,uid(req));
      return {data:await adapter.getPositions(),product:'contracts'};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error consultando posiciones"}});}
  });

  app.get("/connections/:id/contracts/orders", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.getContractOpenOrders!=='function') return reply.code(501).send({error:{message:"Consulta de órdenes abiertas de contratos no disponible para este exchange."}});
      return {data:await adapter.getContractOpenOrders(req.query?.symbol?String(req.query.symbol).toUpperCase():undefined),product:'contracts'};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error consultando órdenes de contratos"}});}
  });

  app.post("/connections/:id/contracts/leverage", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const b=req.body??{};
      if(b.confirmLive!==true) return reply.code(400).send({error:{message:"Se requiere confirmLive=true para cambiar el apalancamiento real."}});
      if(!b.symbol||!Number.isInteger(Number(b.leverage))||Number(b.leverage)<1||!['isolated','cross'].includes(String(b.marginMode)))
        return reply.code(400).send({error:{message:"Símbolo, leverage entero y marginMode válido son obligatorios."}});
      const connection=await assertTrading(req.params.id,uid(req));
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.setContractLeverage!=='function') return reply.code(501).send({error:{message:"Cambio de leverage independiente no disponible para este exchange; configura el leverage en la orden."}});
      const result=await adapter.setContractLeverage(String(b.symbol).toUpperCase(),Number(b.leverage),b.marginMode);
      const notification=await sendTradeSms(req,uid(req),"TREVALIQ CEX · "+String(connection.exchange).toUpperCase()+" · Apalancamiento cambiado · "+String(b.symbol).toUpperCase()+" · "+String(b.leverage)+"x");
      return {data:result,live:true,notification:{sms:notification}};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error cambiando leverage"}});}
  });

  app.delete("/connections/:id/orders/:orderId", { preHandler: requireAuth }, async (req: any, reply) => {
    try {
      const symbol=String(req.query?.symbol??"").toUpperCase();
      if(!symbol) return reply.code(400).send({error:{message:"El parámetro symbol es obligatorio."}});
      const connection=await assertTrading(req.params.id,uid(req));
      const adapter:any=await service().adapter(req.params.id,uid(req));
      if(typeof adapter.cancelSpotOrder!=='function') return reply.code(501).send({error:{message:"Cancelación Spot no implementada para este exchange."}});
      const result=await adapter.cancelSpotOrder(symbol,String(req.params.orderId));
      const notification=await sendTradeSms(req,uid(req),"TREVALIQ CEX · "+String(connection.exchange).toUpperCase()+" · Cancelación de orden Spot · "+symbol+" · ID "+String(req.params.orderId));
      return {data:result,live:true,notification:{sms:notification}};
    }catch(e:any){return reply.code(e.statusCode??400).send({error:e.toPublic?.()??{message:e.message??"Error cancelando orden"}});}
  });

  const readMethods: Record<string, string> = {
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
