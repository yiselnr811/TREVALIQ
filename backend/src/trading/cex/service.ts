import { randomUUID } from 'node:crypto';
import { CexError } from './errors';
import { REGISTRY } from './registry';
import type { AdapterOptions, Credentials, ExchangeAdapter, ExchangeId, PermissionReport } from './types';
import type { Vault } from './vault';

export type ConnectionStatus = 'connected' | 'disconnected' | 'permission_error' | 'revoked';

export interface ConnectionRecord {
  id: string; userId: string; exchange: ExchangeId; sandbox: boolean;
  encrypted: string; status: ConnectionStatus; failures: number; tradingAuthorized: boolean;
  permissions: PermissionReport; lastOkAt?: number; lastError?: string; createdAt: number;
}
export interface ConnectionStore {
  save(r: ConnectionRecord): Promise<void>;
  get(id: string): Promise<ConnectionRecord | undefined>;
  delete(id: string): Promise<void>;
  listAll(): Promise<ConnectionRecord[]>;
}
export class MemoryStore implements ConnectionStore {
  m = new Map<string, ConnectionRecord>();
  async save(r: ConnectionRecord) { this.m.set(r.id, r); }
  async get(id: string) { return this.m.get(id); }
  async delete(id: string) { this.m.delete(id); }
  async listAll() { return [...this.m.values()]; }
}

/** Vista pública: NUNCA incluye credenciales ni el blob cifrado. */
export const toPublic = (r: ConnectionRecord) => ({
  id: r.id, exchange: r.exchange, sandbox: r.sandbox, status: r.status, tradingAuthorized: !!r.tradingAuthorized,
  permissions: { canRead: r.permissions.canRead, canTrade: r.permissions.canTrade, canWithdraw: r.permissions.canWithdraw, canTransfer: r.permissions.canTransfer, verified: r.permissions.verified },
  lastOkAt: r.lastOkAt, lastError: r.lastError,
});

const DISCONNECT_AFTER = 3; // fallos consecutivos antes de marcar "disconnected"

export class CexService {
  private store: ConnectionStore;
  private vault: Vault;
  private factories: Record<string, any>;
  constructor(store: ConnectionStore, vault: Vault, factories: Record<string, any> = REGISTRY) {
    this.store = store; this.vault = vault; this.factories = factories;
  }

  private adapterFor(r: ConnectionRecord, creds: Credentials): ExchangeAdapter {
    return this.factories[r.exchange](creds, { sandbox: r.sandbox });
  }

  /**
   * Conecta una cuenta. Rechaza cualquier API Key que permita retiros o transferencias.
   * Si el exchange detecta trading, exige confirmación explícita del usuario.
   * Si el exchange no permite verificar todos los permisos, guarda por separado
   * la autorización declarada por el usuario y deja la verificación como incompleta.
   */
  async connect(userId: string, exchange: ExchangeId, creds: Credentials,
                opts: AdapterOptions & { attestReadOnly?: boolean; attestTrading?: boolean } = {}) {
    const factory = this.factories[exchange];
    if (!factory) throw new CexError('UNSUPPORTED', exchange, 'Exchange no soportado');
    const adapter = factory(creds, { sandbox: opts.sandbox });
    const perms = await adapter.getPermissions();

    if (perms.canWithdraw || perms.canTransfer) throw new CexError('UNSAFE_PERMISSIONS', exchange, 'La API Key permite retiros o transferencias. TREVALIQ no acepta claves con esos permisos.');
    if (perms.canTrade && !opts.attestTrading) throw new CexError('UNSAFE_PERMISSIONS', exchange, 'La API Key permite operar. Confirma explícitamente trading real para conectarla.');
    if (!perms.verified && !opts.attestReadOnly && !opts.attestTrading) throw new CexError('UNSAFE_PERMISSIONS', exchange, 'No se pueden verificar todos los permisos. Confirma explícitamente el alcance de la API key.');

    const id = randomUUID();
    await this.store.save({
      id, userId, exchange, sandbox: !!opts.sandbox, encrypted: this.vault.encrypt(creds, id),
      status: 'connected', failures: 0, tradingAuthorized: !!opts.attestTrading, permissions: perms, lastOkAt: Date.now(), createdAt: Date.now(),
    });
    return (await this.store.get(id))!;
  }

  /** Devuelve un adaptador listo (descifra solo en memoria, nunca se loguea). */
  async adapter(connectionId: string, userId: string): Promise<ExchangeAdapter> {
    const r = await this.store.get(connectionId);
    if (!r || r.userId !== userId || r.status !== 'connected')
      throw new CexError('PERMISSION', 'service', 'Conexión no encontrada');
    return this.adapterFor(r, this.vault.decrypt(r.encrypted, r.id));
  }

  /** Revoca: borra las credenciales cifradas. El usuario debe además eliminar la key en el exchange. */
  async revoke(connectionId: string, userId: string) {
    const r = await this.store.get(connectionId);
    if (!r || r.userId !== userId) throw new CexError('PERMISSION', 'service', 'Conexión no encontrada');
    await this.store.delete(connectionId);
  }

  /** Para un cron en Render: detecta desconexiones y errores de permisos. */
  async healthCheck(connectionId: string) {
    const r = await this.store.get(connectionId);
    if (!r) return undefined;
    try {
      await this.adapterFor(r, this.vault.decrypt(r.encrypted, r.id)).ping();
      Object.assign(r, { status: 'connected', failures: 0, lastOkAt: Date.now(), lastError: undefined });
    } catch (e) {
      const ce = e instanceof CexError ? e : new CexError('NETWORK', r.exchange, 'Fallo desconocido');
      r.lastError = ce.message;
      if (ce.code === 'AUTH' || ce.code === 'PERMISSION') r.status = 'permission_error'; // key borrada/IP/permiso
      else if (++r.failures >= DISCONNECT_AFTER) r.status = 'disconnected';
    }
    await this.store.save(r);
    return toPublic(r);
  }
}
