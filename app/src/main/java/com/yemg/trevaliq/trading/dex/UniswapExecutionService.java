package com.yemg.trevaliq.trading.dex;

import org.json.JSONObject;
import org.web3j.crypto.Credentials;
import org.web3j.crypto.RawTransaction;
import org.web3j.crypto.TransactionEncoder;
import org.web3j.protocol.Web3j;
import org.web3j.protocol.core.DefaultBlockParameterName;
import org.web3j.protocol.core.methods.response.EthGetTransactionCount;
import org.web3j.protocol.core.methods.response.EthEstimateGas;
import org.web3j.protocol.core.methods.request.Transaction;
import org.web3j.protocol.core.methods.response.EthSendTransaction;
import org.web3j.protocol.core.methods.response.TransactionReceipt;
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

    public static JSONObject checkApproval(String apiKey, JSONObject approvalRequest) throws Exception {
        return postApi(apiKey, "/check_approval", approvalRequest);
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
        connection.setRequestProperty("x-permit2-disabled", "true");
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
    public static String broadcast(String privateKey, String rpcUrl, JSONObject transaction,
            boolean userConfirmed) throws Exception {
        if (!userConfirmed) throw new SecurityException("La transacción requiere confirmación explícita.");
        if (privateKey == null || !privateKey.trim().matches("(?i)(0x)?[0-9a-f]{64}"))
            throw new IllegalArgumentException("Clave privada EVM inválida");
        if (rpcUrl == null || !(rpcUrl.startsWith("https://") || rpcUrl.startsWith("http://")))
            throw new IllegalArgumentException("RPC URL no válida");
        if (transaction == null) throw new IllegalArgumentException("Transacción requerida");

        Credentials credentials = Credentials.create(privateKey.trim());
        String from = transaction.optString("from", "");
        if (!from.matches("(?i)0x[0-9a-f]{40}") || !from.equalsIgnoreCase(credentials.getAddress()))
            throw new IllegalArgumentException("La dirección from no coincide con la wallet seleccionada");

        BigInteger chainId = requiredHexOrDecimal(transaction, "chainId");
        BigInteger gasLimit = optionalHexOrDecimal(transaction, "gasLimit", null);
        BigInteger value = optionalHexOrDecimal(transaction, "value", BigInteger.ZERO);
        BigInteger nonce = optionalHexOrDecimal(transaction, "nonce", null);
        String to = transaction.optString("to", "");
        String data = transaction.optString("data", "");
        if (!to.matches("(?i)0x[0-9a-f]{40}"))
            throw new IllegalArgumentException("Destino de contrato inválido");
        if (!data.matches("(?i)0x[0-9a-f]+") || data.length() < 4 || (data.length() & 1) != 0)
            throw new IllegalArgumentException("Calldata ausente o inválido; se cancela para proteger los fondos");
        if (chainId.signum() <= 0 || chainId.bitLength() > 63 || (gasLimit != null && gasLimit.signum() <= 0) || value.signum() < 0)
            throw new IllegalArgumentException("ChainId, gasLimit o value fuera de rango");

        BigInteger gasPrice = optionalHexOrDecimal(transaction, "gasPrice", null);
        BigInteger maxFee = optionalHexOrDecimal(transaction, "maxFeePerGas", null);
        BigInteger priorityFee = optionalHexOrDecimal(transaction, "maxPriorityFeePerGas", null);
        boolean eip1559 = maxFee != null || priorityFee != null;
        if (eip1559 && (maxFee == null || priorityFee == null || maxFee.signum() <= 0
                || priorityFee.signum() < 0 || priorityFee.compareTo(maxFee) > 0))
            throw new IllegalArgumentException("Parámetros EIP-1559 incompletos o inválidos");
        if (!eip1559 && (gasPrice == null || gasPrice.signum() <= 0))
            throw new IllegalArgumentException("La transacción necesita gasPrice o tarifas EIP-1559");

        Web3j web3 = Web3j.build(new HttpService(rpcUrl));
        try {
            BigInteger rpcChainId = web3.ethChainId().send().getChainId();
            if (!chainId.equals(rpcChainId))
                throw new IllegalArgumentException("La red RPC no coincide con chainId de la transacción");
            if (nonce == null) {
                EthGetTransactionCount count = web3.ethGetTransactionCount(
                        credentials.getAddress(), DefaultBlockParameterName.PENDING).send();
                nonce = count.getTransactionCount();
            }
            if (nonce.signum() < 0) throw new IllegalArgumentException("Nonce inválido");
            if (gasLimit == null) {
                Transaction estimateRequest = new Transaction(credentials.getAddress(), nonce, gasPrice,
                        null, to, value, data);
                EthEstimateGas estimate = web3.ethEstimateGas(estimateRequest).send();
                if (estimate.hasError() || estimate.getAmountUsed() == null || estimate.getAmountUsed().signum() <= 0)
                    throw new IllegalStateException("No se pudo estimar el gas de la transacción.");
                gasLimit = estimate.getAmountUsed().multiply(BigInteger.valueOf(120)).divide(BigInteger.valueOf(100));
            }

            RawTransaction raw;
            if (eip1559) {
                raw = RawTransaction.createTransaction(chainId.longValue(), nonce, gasLimit,
                        to, value, data, priorityFee, maxFee);
            } else {
                raw = RawTransaction.createTransaction(nonce, gasPrice, gasLimit, to, value, data);
            }

            byte[] signed = TransactionEncoder.signMessage(raw, credentials);
            EthSendTransaction response = web3.ethSendRawTransaction(Numeric.toHexString(signed)).send();
            if (response.hasError())
                throw new IllegalStateException("RPC rechazó la transacción: " + response.getError().getMessage());
            String txHash = response.getTransactionHash();
            if (txHash == null || !txHash.matches("(?i)0x[0-9a-f]{64}"))
                throw new IllegalStateException("El RPC no devolvió un hash de transacción válido");
            return txHash;
        } finally {
            web3.shutdown();
        }
    }

    /** Waits for an on-chain receipt and rejects reverted transactions. */
    public static TransactionReceipt waitForReceipt(String rpcUrl, String txHash, int timeoutSeconds) throws Exception {
        if (timeoutSeconds < 1 || timeoutSeconds > 600) throw new IllegalArgumentException("Timeout inválido");
        Web3j web3 = Web3j.build(new HttpService(rpcUrl));
        long deadline = System.currentTimeMillis() + timeoutSeconds * 1000L;
        try {
            while (System.currentTimeMillis() < deadline) {
                org.web3j.protocol.core.methods.response.EthGetTransactionReceipt response =
                        web3.ethGetTransactionReceipt(txHash).send();
                if (response.getTransactionReceipt().isPresent()) {
                    TransactionReceipt receipt = response.getTransactionReceipt().get();
                    if ("0x0".equalsIgnoreCase(receipt.getStatus()))
                        throw new IllegalStateException("La transacción fue revertida en la blockchain: " + txHash);
                    return receipt;
                }
                Thread.sleep(1500L);
            }
            throw new java.util.concurrent.TimeoutException("La transacción aún no tiene confirmación. Hash: " + txHash);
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
