import { beforeAll, describe, expect, it } from "vitest";

let encryptSecret: (value: string) => string;
let decryptSecret: (value: string) => string;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.PORT = "3000";
  process.env.HOST = "0.0.0.0";
  process.env.DATABASE_URL =
    "postgresql://ci:ci@localhost:5432/trevaliq_test";
  process.env.JWT_SECRET =
    "trevaliq-ci-only-secret-not-for-production-2026";
  process.env.ENCRYPTION_KEY =
    "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
  process.env.CORS_ORIGIN = "http://localhost:3000";

  const crypto = await import("../../../src/security/crypto");
  encryptSecret = crypto.encryptSecret;
  decryptSecret = crypto.decryptSecret;
});

describe("AES-256-GCM credential encryption", () => {
  it("recovers the original secret", () => {
    const original = "fake-exchange-secret-for-testing";
    const encrypted = encryptSecret(original);

    expect(decryptSecret(encrypted)).toBe(original);
  });

  it("uses a different IV for every encryption", () => {
    const first = encryptSecret("same-secret");
    const second = encryptSecret("same-secret");

    expect(first).not.toBe(second);
    expect(decryptSecret(first)).toBe("same-secret");
    expect(decryptSecret(second)).toBe("same-secret");
  });

  it("rejects a modified authentication tag", () => {
    const encrypted = encryptSecret("secret-to-protect");
    const parts = encrypted.split(".");

    parts[1] = (parts[1][0] === "A" ? "B" : "A") + parts[1].slice(1);

    expect(() => decryptSecret(parts.join("."))).toThrow();
  });

  it("rejects an invalid encrypted format", () => {
    expect(() => decryptSecret("invalid-data")).toThrow();
  });
});
