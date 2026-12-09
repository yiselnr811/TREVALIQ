import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Credentials } from './types.ts';

/**
 * Cifrado AES-256-GCM. La clave maestra vive SOLO en una variable de entorno
 * de Render (CEX_MASTER_KEY, 32 bytes en base64). `aad` liga el cifrado al id
 * de la conexión: un blob copiado a otra fila no se puede descifrar.
 */
export class Vault {
  private key: Buffer;
  constructor(masterKeyB64: string | undefined = process.env.CEX_MASTER_KEY) {
    if (!masterKeyB64) throw new Error('CEX_MASTER_KEY no configurada');
    this.key = Buffer.from(masterKeyB64, 'base64');
    if (this.key.length !== 32) throw new Error('CEX_MASTER_KEY debe ser de 32 bytes (base64)');
  }
  encrypt(c: Credentials, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(JSON.stringify(c), 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
  }
  decrypt(blob: string, aad: string): Credentials {
    const [v, iv, tag, ct] = blob.split(':');
    if (v !== 'v1') throw new Error('Formato de credencial no soportado');
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64'));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8'));
  }
}
