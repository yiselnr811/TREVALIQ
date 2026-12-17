package com.yemg.trevaliq.trading.dex;

import org.json.JSONArray;
import org.json.JSONObject;
import org.msgpack.core.MessagePack;
import org.msgpack.core.MessageBufferPacker;
import org.web3j.crypto.ECKeyPair;
import org.web3j.crypto.Keys;
import org.web3j.crypto.Hash;
import org.web3j.crypto.Sign;
import org.web3j.utils.Numeric;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Hyperliquid L1 order flow. Signing follows the documented phantom-Agent scheme:
 * MessagePack(action) || nonce(uint64 BE) || vault marker, then EIP-712 Agent.
 * Keys are supplied by the caller from local custody and are never transmitted.
 */
public final class HyperliquidOrderService {
    private static final String ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
    private HyperliquidOrderService() {}

    /**
     * Submits one limit order. Call only after explicit user confirmation.
     * assetIndex is the Hyperliquid asset index; limitPrice and size are wire-format decimals.
     * tif must be Gtc, Ioc, or Alo. reduceOnly may be used to reduce existing exposure.
     */
    public static JSONObject submitLimitOrder(boolean testnet, String privateKeyHex,
            String coin, int assetIndex, boolean isBuy, String size, String limitPrice,
            boolean reduceOnly, String tif, long nonce, boolean userConfirmed) throws Exception {
        if (!userConfirmed) throw new SecurityException("La orden requiere confirmación explícita.");
        if (privateKeyHex == null || !privateKeyHex.matches("(?i)(0x)?[0-9a-f]{64}"))
            throw new IllegalArgumentException("Clave privada EVM inválida");
        if (coin == null || coin.trim().isEmpty()) throw new IllegalArgumentException("Coin requerido");
        if (assetIndex < 0) throw new IllegalArgumentException("assetIndex inválido");
        requirePositiveDecimal(size, "size");
        requirePositiveDecimal(limitPrice, "limitPrice");
        if (!("Gtc".equals(tif) || "Ioc".equals(tif) || "Alo".equals(tif)))
            throw new IllegalArgumentException("TIF debe ser Gtc, Ioc o Alo");
        if (nonce <= 0) throw new IllegalArgumentException("Nonce inválido");

        // Wire schema order is significant to Hyperliquid's MessagePack action hash.
        JSONObject order = new JSONObject();
        order.put("a", assetIndex);
        order.put("b", isBuy);
        order.put("p", limitPrice);
        order.put("s", size);
        order.put("r", reduceOnly);
        JSONObject limit = new JSONObject(); limit.put("tif", tif);
        JSONObject orderType = new JSONObject(); orderType.put("limit", limit);
        order.put("t", orderType);

        JSONObject action = new JSONObject();
        action.put("type", "order");
        JSONArray orders = new JSONArray(); orders.put(order);
        action.put("orders", orders);
        action.put("grouping", "na");

        byte[] connectionId = actionHash(assetIndex, isBuy, limitPrice, size, reduceOnly, tif, nonce);
        String source = testnet ? "b" : "a";
        byte[] digest = agentDigest(source, connectionId);
        String key = privateKeyHex.startsWith("0x") ? privateKeyHex.substring(2) : privateKeyHex;
        ECKeyPair pair = ECKeyPair.create(new BigInteger(key, 16));
        Sign.SignatureData sig = Sign.signMessage(digest, pair, false);
        JSONObject signature = new JSONObject();
        signature.put("r", Numeric.toHexString(sig.getR()));
        signature.put("s", Numeric.toHexString(sig.getS()));
        int v = sig.getV()[0] & 0xff;
        if (v < 27) v += 27;
        signature.put("v", v);

        JSONObject request = new JSONObject();
        request.put("action", action);
        request.put("nonce", nonce);
        request.put("signature", signature);

        String endpoint = testnet ? "https://api.hyperliquid-testnet.xyz/exchange"
                                  : "https://api.hyperliquid.xyz/exchange";
        return postJson(endpoint, request);
    }

    /** Cancels one open order by its exchange order ID after explicit confirmation. */
    public static JSONObject cancelOrder(boolean testnet, String privateKeyHex, int assetIndex,
            long orderId, long nonce, boolean userConfirmed) throws Exception {
        if (!userConfirmed) throw new SecurityException("La cancelación requiere confirmación explícita.");
        if (privateKeyHex == null || !privateKeyHex.matches("(?i)(0x)?[0-9a-f]{64}"))
            throw new IllegalArgumentException("Clave privada EVM inválida");
        if (assetIndex < 0 || orderId <= 0 || nonce <= 0)
            throw new IllegalArgumentException("Activo, orderId o nonce inválido");
        JSONObject cancel = new JSONObject(); cancel.put("a", assetIndex); cancel.put("o", orderId);
        JSONArray cancels = new JSONArray(); cancels.put(cancel);
        JSONObject action = new JSONObject(); action.put("type", "cancel"); action.put("cancels", cancels);
        byte[] packed;
        try (MessageBufferPacker p = MessagePack.newDefaultBufferPacker()) {
            p.packMapHeader(2);
            p.packString("type"); p.packString("cancel");
            p.packString("cancels"); p.packArrayHeader(1);
            p.packMapHeader(2);
            p.packString("a"); p.packInt(assetIndex);
            p.packString("o"); p.packLong(orderId);
            packed = p.toByteArray();
        }
        byte[] nonceBytes = new byte[8];
        long n = nonce;
        for (int i=7;i>=0;i--) { nonceBytes[i]=(byte)(n & 0xff); n >>>= 8; }
        byte[] connectionId = Hash.sha3(concat(packed, nonceBytes, new byte[]{0x00}));
        byte[] digest = agentDigest(testnet ? "b" : "a", connectionId);
        String key = privateKeyHex.startsWith("0x") ? privateKeyHex.substring(2) : privateKeyHex;
        ECKeyPair pair = ECKeyPair.create(new BigInteger(key, 16));
        Sign.SignatureData sig = Sign.signMessage(digest, pair, false);
        JSONObject signature = new JSONObject();
        signature.put("r", Numeric.toHexString(sig.getR()));
        signature.put("s", Numeric.toHexString(sig.getS()));
        int v = sig.getV()[0] & 0xff; if (v < 27) v += 27;
        signature.put("v", v);
        JSONObject request = new JSONObject(); request.put("action", action);
        request.put("nonce", nonce); request.put("signature", signature);
        String endpoint = testnet ? "https://api.hyperliquid-testnet.xyz/exchange" : "https://api.hyperliquid.xyz/exchange";
        return postJson(endpoint, request);
    }

    /** Returns the EIP-712 Agent digest for an action hash, exposed for offline test vectors. */
    public static byte[] agentDigest(String source, byte[] connectionId) {
        if (!("a".equals(source) || "b".equals(source)) || connectionId == null || connectionId.length != 32)
            throw new IllegalArgumentException("Agent source/hash inválidos");
        byte[] domainType = keccak("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
        byte[] agentType = keccak("Agent(string source,bytes32 connectionId)");
        byte[] domain = keccak(concat(domainType, keccak("Exchange"), keccak("1"),
                uintWord(BigInteger.valueOf(1337)), addressWord(ZERO_ADDRESS)));
        byte[] agent = keccak(concat(agentType, keccak(source), connectionId));
        return keccak(concat(new byte[]{0x19, 0x01}, domain, agent));
    }

    private static byte[] actionHash(int assetIndex, boolean isBuy, String price, String size,
            boolean reduceOnly, String tif, long nonce) throws Exception {
        // MessagePack ordered maps, explicitly emitted (not JSONObject.toString()).
        byte[] packed;
        try (MessageBufferPacker p = MessagePack.newDefaultBufferPacker()) {
            p.packMapHeader(3);
            p.packString("type"); p.packString("order");
            p.packString("orders"); p.packArrayHeader(1);
            p.packMapHeader(6);
            p.packString("a"); p.packInt(assetIndex);
            p.packString("b"); p.packBoolean(isBuy);
            p.packString("p"); p.packString(price);
            p.packString("s"); p.packString(size);
            p.packString("r"); p.packBoolean(reduceOnly);
            p.packString("t"); p.packMapHeader(1);
            p.packString("limit"); p.packMapHeader(1);
            p.packString("tif"); p.packString(tif);
            p.packString("grouping"); p.packString("na");
            packed = p.toByteArray();
        }
        byte[] nonceBytes = new byte[8];
        for (int i=7;i>=0;i--) { nonceBytes[i]=(byte)(nonce & 0xff); nonce >>>= 8; }
        return Hash.sha3(concat(packed, nonceBytes, new byte[]{0x00}));
    }

    private static JSONObject postJson(String endpoint, JSONObject body) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(endpoint).openConnection();
        c.setRequestMethod("POST"); c.setConnectTimeout(20000); c.setReadTimeout(30000);
        c.setDoOutput(true); c.setRequestProperty("Content-Type","application/json");
        c.setRequestProperty("Accept","application/json");
        byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
        try(OutputStream os=c.getOutputStream()){os.write(bytes);}
        int code=c.getResponseCode();
        InputStream stream=code>=200&&code<300?c.getInputStream():c.getErrorStream();
        StringBuilder text=new StringBuilder();
        if(stream!=null)try(BufferedReader br=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){String line;while((line=br.readLine())!=null)text.append(line);}
        c.disconnect();
        JSONObject result=text.length()==0?new JSONObject():new JSONObject(text.toString());
        if(code<200||code>=300)throw new IOException("Hyperliquid HTTP "+code+": "+result.optString("message",text.toString()));
        if ("err".equalsIgnoreCase(result.optString("status")))
            throw new IOException("Hyperliquid rechazó la acción: "+result.optString("response",result.toString()));

        // Hyperliquid can return HTTP 200 and status=ok while an individual
        // order inside response.data.statuses is rejected. Surface those errors
        // instead of letting the UI present an HTTP success as an accepted order.
        JSONObject response = result.optJSONObject("response");
        JSONObject data = response == null ? null : response.optJSONObject("data");
        JSONArray statuses = data == null ? null : data.optJSONArray("statuses");
        if (statuses != null) {
            if (statuses.length() == 0)
                throw new IOException("Hyperliquid no confirmó ningún estado de orden: " + result);
            for (int i = 0; i < statuses.length(); i++) {
                Object item = statuses.opt(i);
                if (item instanceof JSONObject) {
                    JSONObject status = (JSONObject) item;
                    String error = status.optString("error", "");
                    if (!error.isEmpty())
                        throw new IOException("Hyperliquid rechazó la orden: " + error);
                }
            }
        }
        return result;
    }

    public static String addressFromPrivateKey(String privateKeyHex) {
        if (privateKeyHex == null || !privateKeyHex.matches("(?i)(0x)?[0-9a-f]{64}"))
            throw new IllegalArgumentException("Clave privada EVM inválida");
        String key = privateKeyHex.startsWith("0x") ? privateKeyHex.substring(2) : privateKeyHex;
        return "0x" + Keys.getAddress(ECKeyPair.create(new BigInteger(key, 16)));
    }

    private static void requirePositiveDecimal(String value,String label) {
        try { if(value==null || new BigInteger(value.replace(".","")).signum()<=0 || !value.matches("[0-9]+(\\.[0-9]+)?")) throw new IllegalArgumentException(label+" debe ser decimal positivo"); }
        catch(NumberFormatException e){throw new IllegalArgumentException(label+" inválido");}
    }
    private static byte[] keccak(String value){return Hash.sha3(value.getBytes(StandardCharsets.UTF_8));}
    private static byte[] keccak(byte[] value){return Hash.sha3(value);}
    private static byte[] uintWord(BigInteger value){byte[] raw=value.toByteArray();byte[] out=new byte[32];int src=Math.max(0,raw.length-32);int len=Math.min(raw.length,32);System.arraycopy(raw,src,out,32-len,len);return out;}
    private static byte[] addressWord(String address){byte[] raw=Numeric.hexStringToByteArray(address);byte[] out=new byte[32];System.arraycopy(raw,0,out,32-raw.length,raw.length);return out;}
    private static byte[] concat(byte[]... arrays){int n=0;for(byte[] a:arrays)n+=a.length;byte[] out=new byte[n];int p=0;for(byte[] a:arrays){System.arraycopy(a,0,out,p,a.length);p+=a.length;}return out;}
}
