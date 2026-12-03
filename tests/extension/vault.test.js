// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  createVaultRecord,
  emptyVaultData,
  resealVaultRecord,
  unlockVaultRecord,
  validatePassphrase,
} from "../../extension/lib/vault.js";

const PASSPHRASE = "powersignals-test-passphrase";
const MARKER = "ZX-PLAINTEXT-MARKER-93847";

const SECRET_DATA = {
  accounts: {
    deriv: {
      broker: "deriv",
      accountId: MARKER,
      currency: "USD",
      verified: true,
    },
    exness: null,
  },
};

describe("local vault", () => {
  it("stores only KDF metadata and authenticated ciphertext", async () => {
    const { record } = await createVaultRecord(PASSPHRASE, SECRET_DATA);
    const serialized = JSON.stringify(record);

    expect(record.version).toBe(1);
    expect(record.kdf.name).toBe("PBKDF2-SHA-256");
    expect(record.kdf.iterations).toBe(PBKDF2_ITERATIONS);
    expect(base64ToBytes(record.kdf.salt)).toHaveLength(16);
    expect(base64ToBytes(record.cipher.iv)).toHaveLength(12);
    expect(record.cipher.name).toBe("AES-256-GCM");

    expect(Object.keys(record).sort()).toEqual([
      "cipher",
      "kdf",
      "updatedAt",
      "version",
    ]);
    expect(serialized).not.toContain(PASSPHRASE);
    expect(serialized).not.toContain(MARKER);
    expect(serialized).not.toContain("accounts");
  });

  it("unlocks with the passphrase and rejects a wrong one", async () => {
    const { record } = await createVaultRecord(PASSPHRASE, SECRET_DATA);

    const unlocked = await unlockVaultRecord(record, PASSPHRASE);
    expect(unlocked.data).toEqual(SECRET_DATA);

    await expect(
      unlockVaultRecord(record, "not-the-right-passphrase"),
    ).rejects.toThrow();
  });

  it("rejects a tampered ciphertext", async () => {
    const { record } = await createVaultRecord(PASSPHRASE, emptyVaultData());
    const tampered = structuredClone(record);
    const first = tampered.cipher.data[0] === "A" ? "B" : "A";
    tampered.cipher.data = `${first}${tampered.cipher.data.slice(1)}`;

    await expect(unlockVaultRecord(tampered, PASSPHRASE)).rejects.toThrow();
  });

  it("reseals with a fresh IV and keeps the same salt", async () => {
    const created = await createVaultRecord(PASSPHRASE, emptyVaultData());
    const nextData = {
      accounts: {
        deriv: null,
        exness: {
          broker: "exness",
          accountId: "LOCAL-REFERENCE-77",
          server: "Exness-MT5Real",
          verified: false,
        },
      },
    };

    const resealed = await resealVaultRecord(
      created.record,
      created.key,
      nextData,
    );

    expect(resealed.cipher.iv).not.toBe(created.record.cipher.iv);
    expect(resealed.cipher.data).not.toBe(created.record.cipher.data);
    expect(resealed.kdf.salt).toBe(created.record.kdf.salt);
    expect(resealed.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const unlocked = await unlockVaultRecord(resealed, PASSPHRASE);
    expect(unlocked.data).toEqual(nextData);
  });

  it("rejects unsupported or malformed records", async () => {
    const { record } = await createVaultRecord(PASSPHRASE, emptyVaultData());

    await expect(
      unlockVaultRecord({ ...record, version: 99 }, PASSPHRASE),
    ).rejects.toThrow(/compatible/i);

    await expect(
      unlockVaultRecord(
        { ...record, kdf: { ...record.kdf, iterations: 10 } },
        PASSPHRASE,
      ),
    ).rejects.toThrow(/key-derivation/i);

    await expect(
      unlockVaultRecord(
        { ...record, cipher: { ...record.cipher, data: null } },
        PASSPHRASE,
      ),
    ).rejects.toThrow(/incomplete/i);

    await expect(
      unlockVaultRecord(
        { ...record, kdf: { ...record.kdf, salt: bytesToBase64(new Uint8Array(4)) } },
        PASSPHRASE,
      ),
    ).rejects.toThrow(/salt/i);
  });
});

describe("passphrase validation", () => {
  it("requires 10 to 256 characters", () => {
    expect(validatePassphrase(undefined).ok).toBe(false);
    expect(validatePassphrase("short").ok).toBe(false);
    expect(validatePassphrase("a".repeat(257)).ok).toBe(false);
    expect(validatePassphrase("0123456789").ok).toBe(true);
    expect(validatePassphrase("a memorable passphrase").ok).toBe(true);
  });

  it("round-trips binary values through base64", () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});
