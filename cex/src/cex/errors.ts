export type CexErrorCode =
  | 'AUTH'               // key/secret/passphrase inválidos
  | 'PERMISSION'         // falta permiso de lectura o IP no autorizada
  | 'UNSAFE_PERMISSIONS' // la key tiene trading/retiro/transferencia
  | 'RATE_LIMIT'
  | 'REGION'             // bloqueo geográfico / legal
  | 'NETWORK'
  | 'UNSUPPORTED'
  | 'EXCHANGE';

export class CexError extends Error {
  readonly code: CexErrorCode;
  readonly exchange: string;
  readonly retryAfterMs?: number;
  constructor(code: CexErrorCode, exchange: string, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'CexError';
    this.code = code;
    this.exchange = exchange;
    this.retryAfterMs = retryAfterMs;
  }
  /** Mensaje seguro para la APK (nunca incluye credenciales). */
  toPublic() {
    return { code: this.code, exchange: this.exchange, message: this.message };
  }
}
