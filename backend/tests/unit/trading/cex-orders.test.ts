import { describe, expect, it } from "vitest";
import { createBinance } from "../../../src/trading/cex/adapters/binance";
import { createBybit } from "../../../src/trading/cex/adapters/bybit";
import { createOkx } from "../../../src/trading/cex/adapters/okx";
import { createKucoin } from "../../../src/trading/cex/adapters/kucoin";
import { HttpClient } from "../../../src/trading/cex/http";

const credentials = { apiKey: "test-key", apiSecret: "test-secret", passphrase: "test-pass" };
function mockHttp(exchange: string, handler: (url: string, init: any) => unknown) {
  return new HttpClient({
    exchange, baseUrl: "https://unit.test", maxRetries: 2,
    fetchImpl: async (url, init) => ({
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify(handler(url, init)),
    }),
  });
}

describe("CEX live Spot order adapters", () => {
  it("Binance signs and submits a LIMIT order, then cancels it", async () => {
    const calls: any[] = [];
    const http = mockHttp("binance", (url, init) => {
      calls.push({ url, init });
      return init.method === "DELETE" ? { symbol: "BTCUSDT", orderId: 7, status: "CANCELED" } :
        { symbol: "BTCUSDT", orderId: 7, clientOrderId: "trev-001", type: "LIMIT", status: "NEW", origQty: "0.01", price: "60000" };
    });
    const adapter = createBinance(credentials, {}, http);
    const placed = await adapter.placeSpotOrder!({ symbol: "BTCUSDT", side: "buy", type: "limit", quantity: 0.01, price: 60000, clientOrderId: "trev-001" });
    expect(placed.orderId).toBe("7");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toContain("signature=");
    await adapter.cancelSpotOrder!("BTCUSDT", "7");
    expect(calls[1].init.method).toBe("DELETE");
  });

  it("Bybit signs the exact JSON body and uses V5 Spot endpoints", async () => {
    const calls: any[] = [];
    const http = mockHttp("bybit", (url, init) => {
      calls.push({ url, init });
      return { retCode: 0, result: { orderId: "by-1" } };
    });
    const adapter = createBybit(credentials, {}, http);
    const placed = await adapter.placeSpotOrder!({ symbol: "ETHUSDT", side: "sell", type: "market", quantity: 0.2, clientOrderId: "trev-002" });
    expect(placed.orderId).toBe("by-1");
    expect(calls[0].url).toContain("/v5/order/create");
    expect(calls[0].init.body).toContain('"category":"spot"');
    expect(calls[0].init.headers["X-BAPI-SIGN"]).toBeTruthy();
    await adapter.cancelSpotOrder!("ETHUSDT", "by-1");
    expect(calls[1].url).toContain("/v5/order/cancel");
  });

  it("OKX signs POST body and rejects per-order failures", async () => {
    const http = mockHttp("okx", () => ({ code: "0", data: [{ ordId: "ok-1", sCode: "0", sMsg: "" }] }));
    const adapter = createOkx(credentials, {}, http);
    const placed = await adapter.placeSpotOrder!({ symbol: "BTC-USDT", side: "buy", type: "limit", quantity: 0.01, price: 60000, clientOrderId: "trev-003" });
    expect(placed.orderId).toBe("ok-1");
    const rejecting = createOkx(credentials, {}, mockHttp("okx", () => ({ code: "0", data: [{ ordId: "", sCode: "51000", sMsg: "invalid" }] })));
    await expect(rejecting.placeSpotOrder!({ symbol: "BTC-USDT", side: "buy", type: "market", quantity: 0.01, clientOrderId: "trev-004" })).rejects.toThrow(/rechazó la orden/);
  });

  it("KuCoin signs POST body and returns the exchange order id", async () => {
    const calls: any[] = [];
    const http = mockHttp("kucoin", (url, init) => {
      calls.push({ url, init });
      return { code: "200000", data: { orderId: "kc-1" } };
    });
    const adapter = createKucoin(credentials, {}, http);
    const placed = await adapter.placeSpotOrder!({ symbol: "BTC-USDT", side: "buy", type: "market", quantity: 0.01, clientOrderId: "trev-005" });
    expect(placed.orderId).toBe("kc-1");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers["KC-API-SIGN"]).toBeTruthy();
    await adapter.cancelSpotOrder!("BTC-USDT", "kc-1");
    expect(calls[1].init.method).toBe("DELETE");
  });

  it("does not retry a non-idempotent POST when the response is uncertain", async () => {
    let attempts = 0;
    const http = new HttpClient({
      exchange: "test", baseUrl: "https://unit.test", maxRetries: 4,
      fetchImpl: async () => { attempts++; throw new Error("connection reset after request"); },
    });
    await expect(http.postOnce("/orders", {}, { symbol: "BTCUSDT" })).rejects.toThrow();
    expect(attempts).toBe(1);
  });
});
