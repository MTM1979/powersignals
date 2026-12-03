/**
 * Local vault primitives.
 *
 * The vault record contains only a salt, an IV and ciphertext. The passphrase
 * and the derived AES key are never written to storage. The service worker
 * keeps the key in memory for the unlocked session and drops it on lock or
 * when the worker is torn down.
 */

export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MIN_PASSPHRASE = 10;
const MAX_PASSPHRASE = 256;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function validatePassphrase(passphrase) {
  if (typeof passphrase !== "string") {
    return { ok: false, error: "Enter a passphrase." };
  }
  if (passphrase.length < MIN_PASSPHRASE) {
    return {
      ok: false,
      error: `Use at least ${MIN_PASSPHRASE} characters. A short phrase you can remember is fine.`,
    };
  }
  if (passphrase.length > MAX_PASSPHRASE) {
    return { ok: false, error: "That passphrase is too long." };
  }
  return { ok: true };
}

export async function deriveKey(passphrase, salt, iterations = PBKDF2_ITERATIONS) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptJson(value, key) {
  const iv = randomBytes(IV_BYTES);
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext,
  );

  return {
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptJson(payload, key) {
  if (!payload?.iv || !payload?.data) {
    throw new Error("The vault record is incomplete.");
  }

  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
    key,
    base64ToBytes(payload.data),
  );

  return JSON.parse(decoder.decode(plaintext));
}

export function emptyVaultData() {
  return {
    accounts: {
      deriv: null,
      exness: null,
    },
  };
}

export async function createVaultRecord(passphrase, data = emptyVaultData()) {
  const check = validatePassphrase(passphrase);
  if (!check.ok) throw new Error(check.error);

  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(passphrase, salt);
  const cipher = await encryptJson(data, key);

  return {
    key,
    data,
    record: {
      version: VAULT_VERSION,
      kdf: {
        name: "PBKDF2-SHA-256",
        iterations: PBKDF2_ITERATIONS,
        salt: bytesToBase64(salt),
      },
      cipher: {
        name: "AES-256-GCM",
        iv: cipher.iv,
        data: cipher.data,
      },
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function unlockVaultRecord(record, passphrase) {
  if (!record || record.version !== VAULT_VERSION) {
    throw new Error("No compatible vault was found.");
  }
  if (record.kdf?.name !== "PBKDF2-SHA-256" || record.cipher?.name !== "AES-256-GCM") {
    throw new Error("The vault uses an unsupported format.");
  }

  const iterations = record.kdf.iterations;
  if (
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 1_000_000
  ) {
    throw new Error("The vault key-derivation settings are not supported.");
  }
  if (
    typeof record.kdf.salt !== "string" ||
    typeof record.cipher.iv !== "string" ||
    typeof record.cipher.data !== "string"
  ) {
    throw new Error("The vault record is incomplete.");
  }

  const salt = base64ToBytes(record.kdf.salt);
  if (salt.length !== SALT_BYTES) {
    throw new Error("The vault salt is not supported.");
  }

  const key = await deriveKey(passphrase, salt, iterations);
  const data = await decryptJson(record.cipher, key);

  return { key, data };
}

export async function resealVaultRecord(record, key, data) {
  const cipher = await encryptJson(data, key);
  return {
    ...record,
    cipher: {
      name: "AES-256-GCM",
      iv: cipher.iv,
      data: cipher.data,
    },
    updatedAt: new Date().toISOString(),
  };
}
