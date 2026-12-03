export const VAULT_STORAGE_KEY = "powersignals.vault.v1";

function localArea() {
  if (!globalThis.chrome?.storage?.local) {
    throw new Error("chrome.storage.local is not available in this context.");
  }
  return chrome.storage.local;
}

export async function readVaultRecord() {
  const result = await localArea().get(VAULT_STORAGE_KEY);
  return result[VAULT_STORAGE_KEY] ?? null;
}

export async function writeVaultRecord(record) {
  await localArea().set({ [VAULT_STORAGE_KEY]: record });
}

export async function clearVaultRecord() {
  await localArea().remove(VAULT_STORAGE_KEY);
}
