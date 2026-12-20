ALTER TABLE "ExchangeConnection"
ADD COLUMN IF NOT EXISTS "tradingAuthorized" BOOLEAN NOT NULL DEFAULT false;
