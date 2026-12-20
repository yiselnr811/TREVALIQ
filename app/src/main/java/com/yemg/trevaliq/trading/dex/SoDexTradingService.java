package com.yemg.trevaliq.trading.dex;

import org.json.JSONObject;
import org.web3j.crypto.ECKeyPair;
import org.web3j.crypto.Hash;
import org.web3j.crypto.Sign;
import org.web3j.crypto.Keys;
import org.web3j.utils.Numeric;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.*;
import java.util.Arrays;

/**
 * SoDEX REST v1 signed actions. Private key is consumed locally for EIP-712 signing
 * and is never included in the HTTP body or headers.
 */
public final class SoDexTradingService {
    public static final long MAINNET_CHAIN_ID = 286623L;
    public static final long TESTNET_CHAIN_ID = 138565L;
    private static final String ZERO_ADDRESS = "0000000000000000000000000000000000000000";
    private SoDexTradingService() {}

    public static JSONObject submitOrder(String product, boolean testnet, String apiKeyName,
            String privateKeyHex, String actionType, JSONObject params) throws Exception {
        if (!"spot".equals(product) && !"perps".equals(product))
            throw new IllegalArgumentException("Producto SoDEX debe ser spot o perps");
        if (privateKeyHex == null || !privateKeyHex.matches("(?i)(0x)?[0-9a-f]{64}"))
            throw new IllegalArgumentException("Clave privada EVM inválida");
        if (actionType == null || !actionType.matches("newOrder|cancelOrder|updateLeverage"))
            throw new IllegalArgumentException("Acción no soportada");
        if (params == null) throw new IllegalArgumentException("Parámetros de orden requeridos");

        long chainId = testnet ? TESTNET_CHAIN_ID : MAINNET_CHAIN_ID;
        String domainName = "perps".equals(product) ? "futures" : "spot";
        long nonce = System.currentTimeMillis();

        // Preserve explicit insertion order in this action envelope.
        JSONObject action = new JSONObject();
        action.put("type", actionType);
        action.put("params", params);
        String canonical = action.toString();
        byte[] payloadHash = Hash.sha3(canonical.getBytes(StandardCharsets.UTF_8));

        byte[] domainTypeHash = keccak("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
        byte[] actionTypeHash = keccak("ExchangeAction(bytes32 payloadHash,uint64 nonce)");
        byte[] domainHash = keccak(concat(domainTypeHash, keccak(domainName), keccak("1"),
                uintWord(BigInteger.valueOf(chainId)), addressWord(ZERO_ADDRESS)));
        byte[] structHash = keccak(concat(actionTypeHash, payloadHash, uintWord(BigInteger.valueOf(nonce))));
        byte[] digest = keccak(concat(new byte[]{0x19,0x01}, domainHash, structHash));

        String key = privateKeyHex.startsWith("0x") ? privateKeyHex.substring(2) : privateKeyHex;
        ECKeyPair pair = ECKeyPair.create(new BigInteger(key,16));
        Sign.SignatureData sig = Sign.signMessage(digest, pair, false);
        byte v = sig.getV()[0];
        if ((v & 0xff) < 27) v = (byte)((v & 0xff) + 27);
        String signature = "0x01" + Numeric.toHexStringNoPrefix(sig.getR())
                + Numeric.toHexStringNoPrefix(sig.getS()) + String.format("%02x",v & 0xff);

        String base = testnet ? "https://testnet-gw.sodex.dev/api/v1/" : "https://mainnet-gw.sodex.dev/api/v1/";
        if ("updateLeverage".equals(actionType) && !"perps".equals(product))
            throw new IllegalArgumentException("El apalancamiento solo está disponible en SoDEX Perps");
        String path = "updateLeverage".equals(actionType) ? "perps/trade/leverage"
                : ("spot".equals(product) ? "spot/trade/orders/batch" : "perps/trade/orders");
        HttpURLConnection c=(HttpURLConnection)new URL(base+path).openConnection();
        c.setRequestMethod("cancelOrder".equals(actionType) ? "DELETE" : "POST");
        c.setConnectTimeout(20000); c.setReadTimeout(30000); c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json");
        c.setRequestProperty("Accept","application/json");
        c.setRequestProperty("X-API-Sign",signature);
        c.setRequestProperty("X-API-Nonce",String.valueOf(nonce));
        if (apiKeyName != null && !apiKeyName.trim().isEmpty())
            c.setRequestProperty("X-API-Key",apiKeyName.trim());
        byte[] body=params.toString().getBytes(StandardCharsets.UTF_8);
        try(OutputStream os=c.getOutputStream()){os.write(body);}
        int code=c.getResponseCode();
        InputStream stream=code>=200&&code<300?c.getInputStream():c.getErrorStream();
        StringBuilder text=new StringBuilder();
        if(stream!=null)try(BufferedReader br=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){String line;while((line=br.readLine())!=null)text.append(line);}
        c.disconnect();
        JSONObject result=text.length()==0?new JSONObject():new JSONObject(text.toString());
        if(code<200||code>=300)throw new IOException("SoDEX HTTP "+code+": "+result.optString("error",result.optString("message",text.toString())));
        if(result.optInt("code",0)!=0)throw new IOException("SoDEX rechazó la acción: "+result.optString("error",result.optString("message","error API")));
        return result;
    }

    /** Public market/account reads. No signing key or API credential is sent. */
    public static JSONObject getPublic(String product, boolean testnet, String resource) throws Exception {
        if (!"spot".equals(product) && !"perps".equals(product))
            throw new IllegalArgumentException("Producto SoDEX debe ser spot o perps");
        if (resource == null || !resource.matches("[A-Za-z0-9_./?=&-]{1,180}")
                || resource.startsWith("/") || resource.contains(".."))
            throw new IllegalArgumentException("Recurso SoDEX no permitido");
        String base = testnet ? "https://testnet-gw.sodex.dev/api/v1/" : "https://mainnet-gw.sodex.dev/api/v1/";
        HttpURLConnection c = (HttpURLConnection) new URL(base + product + "/" + resource).openConnection();
        c.setRequestMethod("GET");
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setRequestProperty("Accept", "application/json");
        int code = c.getResponseCode();
        InputStream stream = code >= 200 && code < 300 ? c.getInputStream() : c.getErrorStream();
        StringBuilder text = new StringBuilder();
        if (stream != null) try (BufferedReader br = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line; while ((line = br.readLine()) != null) text.append(line);
        }
        c.disconnect();
        JSONObject result = text.length() == 0 ? new JSONObject() : new JSONObject(text.toString());
        if (code < 200 || code >= 300)
            throw new IOException("SoDEX HTTP " + code + ": " + result.optString("error", result.optString("message", text.toString())));
        if (result.has("code") && result.optInt("code", 0) != 0)
            throw new IOException("SoDEX rechazó la consulta: " + result.optString("error", "error API"));
        return result;
    }

    public static String addressFromPrivateKey(String privateKeyHex) throws Exception {
        String key=privateKeyHex.startsWith("0x")?privateKeyHex.substring(2):privateKeyHex;
        return "0x"+Keys.getAddress(ECKeyPair.create(new BigInteger(key,16)));
    }
    private static byte[] keccak(String value){return Hash.sha3(value.getBytes(StandardCharsets.UTF_8));}
    private static byte[] keccak(byte[] value){return Hash.sha3(value);}
    private static byte[] uintWord(BigInteger value){byte[] raw=value.toByteArray();byte[] out=new byte[32];int src=Math.max(0,raw.length-32);int len=Math.min(raw.length,32);System.arraycopy(raw,src,out,32-len,len);return out;}
    private static byte[] addressWord(String address){String clean=address.startsWith("0x")?address.substring(2):address;byte[] raw=Numeric.hexStringToByteArray("0x"+clean);byte[] out=new byte[32];System.arraycopy(raw,0,out,32-raw.length,raw.length);return out;}
    private static byte[] concat(byte[]... arrays){int n=0;for(byte[] a:arrays)n+=a.length;byte[] out=new byte[n];int p=0;for(byte[] a:arrays){System.arraycopy(a,0,out,p,a.length);p+=a.length;}return out;}
}