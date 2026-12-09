export type DexErrorCode =
  | 'INVALID_ADDRESS'
  | 'SECRET_REJECTED'  // el usuario pegó una clave privada / frase semilla
  | 'BLOCKED_METHOD'   // método RPC fuera de la lista de lectura
  | 'RPC_DOWN'         // todos los endpoints fallaron
  | 'RATE_LIMIT'
  | 'RANGE'            // rango de bloques demasiado grande para el proveedor
  | 'UNSUPPORTED'      // el proveedor no soporta el método
  | 'CHAIN_MISMATCH'   // el endpoint responde otra red
  | 'PROVIDER'
  | 'LIMIT';           // tope de direcciones por usuario

export class DexError extends Error {
  readonly code: DexErrorCode;
  readonly chain: string;
  constructor(code: DexErrorCode, chain: string, message: string) {
    super(message); this.name = 'DexError'; this.code = code; this.chain = chain;
  }
  toPublic() { return { code: this.code, chain: this.chain, message: this.message }; }
}
