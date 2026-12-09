import type { PrismaClient } from "@prisma/client";

type AnyRecord = any;

export class PrismaWatchStore {
  constructor(private readonly prisma: PrismaClient) {}

  private toRecord(row: AnyRecord): AnyRecord {
    return {
      id: row.id,
      userId: row.userId,
      chain: row.chain,
      network: row.network,
      address: row.address,
      label: row.label ?? undefined,
      tokens: row.tokens ?? [],
      contracts: row.contracts ?? [],
      snapshot: row.snapshot ?? undefined,
      transferCursor: row.transferCursor ?? undefined,
      contractCursors: row.contractCursors ?? {},
      status: row.status,
      failures: row.failures ?? 0,
      lastOkAt: row.lastOkAt ? new Date(row.lastOkAt).getTime() : undefined,
      lastError: row.lastError ?? undefined,
      createdAt: new Date(row.createdAt).getTime()
    };
  }

  async save(r: AnyRecord): Promise<void> {
    const data = {
      label: r.label ?? null,
      tokens: r.tokens ?? [],
      contracts: r.contracts ?? [],
      snapshot: r.snapshot ?? undefined,
      transferCursor: r.transferCursor ?? null,
      contractCursors: r.contractCursors ?? {},
      status: r.status,
      failures: r.failures ?? 0,
      lastOkAt: r.lastOkAt ? new Date(r.lastOkAt) : null,
      lastError: r.lastError ?? null
    };

    await this.prisma.walletWatch.upsert({
      where: { id: r.id },
      update: data,
      create: {
        id: r.id,
        userId: r.userId,
        chain: r.chain,
        network: r.network,
        address: r.address,
        ...data
      }
    });
  }

  async get(id: string): Promise<AnyRecord | undefined> {
    const r = await this.prisma.walletWatch.findUnique({ where: { id } });
    return r ? this.toRecord(r) : undefined;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.walletWatch.deleteMany({ where: { id } });
  }

  async listByUser(userId: string): Promise<AnyRecord[]> {
    const rows = await this.prisma.walletWatch.findMany({
      where: { userId }, orderBy: { createdAt: "desc" }
    });
    return rows.map((r: AnyRecord) => this.toRecord(r));
  }

  async listAll(): Promise<AnyRecord[]> {
    const rows = await this.prisma.walletWatch.findMany();
    return rows.map((r: AnyRecord) => this.toRecord(r));
  }
}
