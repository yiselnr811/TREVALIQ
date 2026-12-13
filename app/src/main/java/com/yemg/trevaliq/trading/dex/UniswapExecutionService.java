package com.yemg.trevaliq.trading.dex;

import org.json.JSONObject;
import org.web3j.crypto.Credentials;
import org.web3j.crypto.RawTransaction;
import org.web3j.crypto.TransactionEncoder;
import org.web3j.protocol.Web3j;
import org.web3j.protocol.core.DefaultBlockParameterName;
import org.web3j.protocol.core.methods.response.EthGetTransactionCount;
import org.web3j.protocol.core.methods.response.EthSendTransaction;
import org.web3j.protocol.http.HttpService;
import org.web3j.utils.Numeric;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Uniswap Trading API client plus local EVM transaction signer.
 * Call only from a worker thread. Private keys are consumed locally and never
 * transmitted to TREVALIQ backend or Uniswap's quote API.
 *
 * App integration must collect an Uniswap API key and an RPC URL from the user,
 * persist secrets only using Android Keystore-backed encryption, and show the
 * transaction details before calling broadcast().
 */
public final class UniswapExecutionService {
    private static final String API = "https://trade-api.gateway.uniswap.org/v1";
    private static final String ROUTER_VERSION = "2.1.2";

    private UniswapExecutionService() {}

    public static JSONObject postQuote(String apiKey, JSONObject quoteRequest) throws Exception {
        return postApi(apiKey, "/quote", quoteRequest);
    }

    public static JSONObject postSwap(String apiKey, JSONObject swapRequest) throws Exception {
        return postApi(apiKey, "/swap", swapRequest);
    }

    private static JSONObject postApi(String apiKey, String endpoint, JSONObject body) throws Exception {
        if (apiKey == null || apiKey.trim().isEmpty()) throw new IllegalArgumentException("Uniswap API Key obligatoria");
        HttpURLConnection connection = (HttpURLConnection) new URL(API + endpoint).openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(25000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("x-api-key", apiKey.trim());
        connection.setRequestProperty("x-universal-router-version", ROUTER_VERSION);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int status = connection.getResponseCode();
        InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        String response = read(stream);
        connection.disconnect();
        JSONObject json = response.isEmpty() ? new JSONObject() : new JSONObject(response);
        if (status < 200 || status >= 300) {
            throw new IllegalStateException("Uniswap API HTTP " + status + ": " +
                    json.optString("detail", json.optString("message", json.optString("error", "Solicitud rechazada"))));
        }
        return json;
    }

    /**
     * Signs and broadcasts a transaction returned by Uniswap /swap or /check_approval.
     * Caller MUST show to, value, chainId and a decoded/understood action to the user
     * and obtain an explicit final confirmation before calling this method.
     */
    public static String broadcast(String privateKey, String rpcUrl, JSONObject transaction) throws Exception {
        if (privateKey == null || privateKey.trim().isEmpty()) throw new IllegalArgumentException("Clave privada requerida");
        if (rpcUrl == null || !(rpcUrl.startsWith("https://") || rpcUrl.startsWith("http://")))
            throw new IllegalArgumentException("RPC URL no válida");

        Credentials credentials = Credentials.create(privateKey.trim());
        String from = transaction.optString("from", "");
        if (!from.isEmpty() && !from.equalsIgnoreCase(credentials.getAddress()))
            throw new IllegalArgumentException("La dirección de la transacción no coincide con la wallet seleccionada");

        BigInteger chainId = requiredHexOrDecimal(transaction, "chainId");
        BigInteger nonce = optionalHexOrDecimal(transaction, "nonce", null);
        BigInteger gasLimit = requiredHexOrDecimal(transaction, "gasLimit");
        BigInteger value = optionalHexOrDecimal(transaction, "value", BigInteger.ZERO);
        String to = transaction.optString("to", "");
        String data = transaction.optString("data", "0x");
        BigInteger gasPrice = optionalHexOrDecimal(transaction, "gasPrice", null);
        BigInteger maxFee = optionalHexOrDecimal(transaction, "maxFeePerGas", null);
        BigInteger priorityFee = optionalHexOrDecimal(transaction, "maxPriorityFeePerGas", null);

        RawTransaction raw;
        if (maxFee != null && priorityFee != null) {
            // Use legacy transaction encoding at maxFee as compatible fallback with web3j 4.12.3.
            // This avoids unsupported EIP-1559 overload in this pinned library version.
            raw = RawTransaction.createTransaction(nonce, maxFee, gasLimit, to, value, data);
        } else if (gasPrice != null) {
            raw = RawTransaction.createTransaction(nonce, gasPrice, gasLimit, to, value, data);
        } else {
            throw new IllegalArgumentException("La transacción necesita gasPrice o maxFeePerGas/maxPriorityFeePerGas");
        }

        byte[] signed = TransactionEncoder.signMessage(raw, chainId.longValue(), credentials);
        String signedHex = Numeric.toHexString(signed);
        Web3j web3 = Web3j.build(new HttpService(rpcUrl));
        try {
            EthSendTransaction response = web3.ethSendRawTransaction(signedHex).send();
            if (response.hasError()) throw new IllegalStateException("RPC rechazó la transacción: " + response.getError().getMessage());
            return response.getTransactionHash();
        } finally {
            web3.shutdown();
        }
    }

    public static String addressFromPrivateKey(String privateKey) {
        return Credentials.create(privateKey.trim()).getAddress();
    }

    private static BigInteger requiredHexOrDecimal(JSONObject obj, String key) {
        BigInteger value = optionalHexOrDecimal(obj, key, null);
        if (value == null) throw new IllegalArgumentException("Campo de transacción requerido: " + key);
        return value;
    }

    private static BigInteger optionalHexOrDecimal(JSONObject obj, String key, BigInteger fallback) {
        Object raw = obj.opt(key);
        if (raw == null || raw == JSONObject.NULL) return fallback;
        String value = String.valueOf(raw).trim();
        if (value.isEmpty()) return fallback;
        return value.startsWith("0x") || value.startsWith("0X")
                ? Numeric.toBigInt(value) : new BigInteger(value);
    }

    private static String read(InputStream stream) throws Exception {
        if (stream == null) return "";
        StringBuilder result = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) result.append(line);
        }
        return result.toString();
    }
}
