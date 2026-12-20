import type { PrismaClient } from "@prisma/client";

type AnyRecord = any;

export class PrismaCexStore {
  constructor(private readonly prisma: PrismaClient) {}

  private toRecord(row: AnyRecord): AnyRecord {
    return {
      id: row.id,
      userId: row.account?.userId,
      exchange: row.exchange ?? row.account?.exchange,
      sandbox: row.sandbox ?? false,
      encrypted: row.credentialsEncrypted,
      status: row.status,
      failures: row.failures ?? 0,
      tradingAuthorized: row.tradingAuthorized ?? false,
      permissions: {
        raw: row.permissions ?? [],
        canRead: row.canRead ?? false,
        canTrade: row.canTrade ?? false,
        canWithdraw: row.canWithdraw ?? false,
        canTransfer: row.canTransfer ?? false,
        verified: row.permissionsVerified ?? false
      },
      lastOkAt: row.lastOkAt ? new Date(row.lastOkAt).getTime() : undefined,
      lastError: row.lastError ?? undefined,
      createdAt: new Date(row.createdAt).getTime()
    };
  }

  async save(record: AnyRecord): Promise<void> {
    const p = record.permissions ?? {};
    const raw = Array.isArray(p.raw) ? p.raw : [];

    await this.prisma.tradingAccount.upsert({
      where: { id: record.id },
      update: {
        name: `${record.exchange} connection`,
        exchange: record.exchange,
        isActive: record.status === "connected"
      },
      create: {
        id: record.id,
        userId: record.userId,
        name: `${record.exchange} connection`,
        type: "CEX",
        exchange: record.exchange,
        isActive: record.status === "connected"
      }
    });

    await this.prisma.exchangeConnection.upsert({
      where: { id: record.id },
      update: {
        exchange: record.exchange,
        sandbox: !!record.sandbox,
        status: record.status,
        failures: record.failures ?? 0,
        tradingAuthorized: !!record.tradingAuthorized,
        permissions: raw,
        canRead: !!p.canRead,
        canTrade: !!p.canTrade,
        canWithdraw: !!p.canWithdraw,
        canTransfer: !!p.canTransfer,
        permissionsVerified: !!p.verified,
        credentialsEncrypted: record.encrypted,
        lastError: record.lastError ?? null,
        lastOkAt: record.lastOkAt ? new Date(record.lastOkAt) : null
      },
      create: {
        id: record.id,
        accountId: record.id,
        apiKeyEncrypted: "",
        apiSecretEncrypted: "",
        exchange: record.exchange,
        sandbox: !!record.sandbox,
        status: record.status,
        failures: record.failures ?? 0,
        tradingAuthorized: !!record.tradingAuthorized,
        permissions: raw,
        canRead: !!p.canRead,
        canTrade: !!p.canTrade,
        canWithdraw: !!p.canWithdraw,
        canTransfer: !!p.canTransfer,
        permissionsVerified: !!p.verified,
        credentialsEncrypted: record.encrypted,
        lastError: record.lastError ?? null,
        lastOkAt: record.lastOkAt ? new Date(record.lastOkAt) : null
      }
    });
  }

  async get(id: string): Promise<AnyRecord | undefined> {
    const row = await this.prisma.exchangeConnection.findUnique({
      where: { id }, include: { account: true }
    });
    return row ? this.toRecord(row) : undefined;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.exchangeConnection.deleteMany({ where: { id } });
    await this.prisma.tradingAccount.deleteMany({ where: { id } });
  }

  async listAll(): Promise<AnyRecord[]> {
    const rows = await this.prisma.exchangeConnection.findMany({
      include: { account: true }
    });
    return rows.map((row: AnyRecord) => this.toRecord(row));
  }
}
