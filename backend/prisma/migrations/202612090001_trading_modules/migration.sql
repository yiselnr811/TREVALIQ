ALTER TABLE "ExchangeConnection"
  ADD COLUMN IF NOT EXISTS "exchange" TEXT,
  ADD COLUMN IF NOT EXISTS "sandbox" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'connected',
  ADD COLUMN IF NOT EXISTS "failures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "canTrade" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "canWithdraw" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "canTransfer" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lastError" TEXT,
  ADD COLUMN IF NOT EXISTS "lastOkAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "credentialsEncrypted" TEXT;

CREATE TABLE IF NOT EXISTS "WalletWatch" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "chain" TEXT NOT NULL,
  "network" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "label" TEXT,
  "tokens" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "contracts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "snapshot" JSONB,
  "transferCursor" TEXT,
  "contractCursors" JSONB,
  "status" TEXT NOT NULL DEFAULT 'ok',
  "failures" INTEGER NOT NULL DEFAULT 0,
  "lastOkAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WalletWatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WalletWatch_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "WalletWatch_userId_chain_network_address_key"
  ON "WalletWatch"("userId", "chain", "network", "address");

CREATE INDEX IF NOT EXISTS "WalletWatch_userId_idx"
  ON "WalletWatch"("userId");

CREATE INDEX IF NOT EXISTS "WalletWatch_status_idx"
  ON "WalletWatch"("status");
