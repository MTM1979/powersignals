import { APP_BOARD_PATH, APP_URL, AUTO_LOCK_MINUTES } from "./lib/config.js";
import { validateDerivToken, validateExnessReference } from "./lib/brokers.js";
import {
  createVaultRecord,
  emptyVaultData,
  resealVaultRecord,
  unlockVaultRecord,
  validatePassphrase,
} from "./lib/vault.js";
import {
  clearVaultRecord,
  readVaultRecord,
  writeVaultRecord,
} from "./lib/storage.js";
import { MARKET_LABELS, getSignals } from "./lib/signals.js";

const AUTO_LOCK_ALARM = "powersignals-auto-lock";

/**
 * Content scripts only need the message router. Keep the encrypted record out
 * of their reach where the browser supports access-level restrictions.
 */
try {
  const pending = chrome.storage.local.setAccessLevel?.({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  pending?.catch?.(() => {});
} catch {
  // Older Chromium builds ignore this API; the record is still encrypted.
}

/** In-memory unlocked session. Never persisted. */
let session = null;

function error(message) {
  return { ok: false, error: message };
}

function publicAccount(account) {
  if (!account) return null;
  return {
    broker: account.broker,
    accountId: account.accountId,
    currency: account.currency ?? null,
    accountType: account.accountType ?? null,
    server: account.server ?? null,
    mode: account.mode,
    verified: Boolean(account.verified),
    verifiedAt: account.verifiedAt ?? null,
  };
}

async function getState() {
  const record = await readVaultRecord();
  return {
    ok: true,
    state: {
      hasVault: Boolean(record),
      unlocked: Boolean(session),
      accounts: session
        ? {
            deriv: publicAccount(session.data.accounts?.deriv),
            exness: publicAccount(session.data.accounts?.exness),
          }
        : { deriv: null, exness: null },
      updatedAt: record?.updatedAt ?? null,
      autoLockMinutes: AUTO_LOCK_MINUTES,
    },
  };
}

function scheduleAutoLock() {
  if (!globalThis.chrome?.alarms) return;
  chrome.alarms.create(AUTO_LOCK_ALARM, { delayInMinutes: AUTO_LOCK_MINUTES });
}

function clearAutoLock() {
  if (!globalThis.chrome?.alarms) return;
  chrome.alarms.clear(AUTO_LOCK_ALARM);
}

function lockSession() {
  session = null;
  clearAutoLock();
}

function requireUnlocked() {
  if (!session) {
    throw new Error("Unlock the vault before changing a broker link.");
  }
  return session;
}

async function persistSession() {
  const record = await readVaultRecord();
  if (!record) throw new Error("The vault record is missing. Reset and create it again.");
  const next = await resealVaultRecord(record, session.key, session.data);
  await writeVaultRecord(next);
  scheduleAutoLock();
}

async function handleMessage(message) {
  if (!message || typeof message.type !== "string") {
    return error("Unknown request.");
  }

  switch (message.type) {
    case "GET_STATE":
      return getState();

    case "GET_SIGNALS": {
      const market = typeof message.market === "string" ? message.market : "all";
      if (market !== "all" && !(market in MARKET_LABELS)) {
        return error("Unknown market.");
      }
      return { ok: true, signals: getSignals(market), marketLabels: MARKET_LABELS, appUrl: APP_URL, boardPath: APP_BOARD_PATH };
    }

    case "CREATE_VAULT": {
      if (await readVaultRecord()) {
        return error("A vault already exists in this browser profile.");
      }
      const check = validatePassphrase(message.passphrase);
      if (!check.ok) return error(check.error);

      try {
        const created = await createVaultRecord(
          message.passphrase,
          emptyVaultData(),
        );
        await writeVaultRecord(created.record);
        session = { key: created.key, data: created.data };
        scheduleAutoLock();
        return getState();
      } catch {
        return error("The vault could not be created in this browser profile.");
      }
    }

    case "UNLOCK_VAULT": {
      const record = await readVaultRecord();
      if (!record) return error("No vault exists yet. Create one first.");
      try {
        const unlocked = await unlockVaultRecord(record, message.passphrase);
        session = { key: unlocked.key, data: unlocked.data };
        scheduleAutoLock();
        return getState();
      } catch {
        return error("Incorrect passphrase, or the vault record is damaged.");
      }
    }

    case "LOCK_VAULT": {
      lockSession();
      return getState();
    }

    case "RESET_VAULT": {
      await clearVaultRecord();
      lockSession();
      return getState();
    }

    case "LINK_DERIV": {
      try {
        requireUnlocked();
      } catch (err) {
        return error(err.message);
      }

      const result = await validateDerivToken(message.token);
      if (!result.ok) return error(result.error);

      session.data.accounts.deriv = result.account;
      await persistSession();
      return getState();
    }

    case "LINK_EXNESS": {
      try {
        requireUnlocked();
      } catch (err) {
        return error(err.message);
      }

      const result = validateExnessReference(
        message.reference,
        message.server,
      );
      if (!result.ok) return error(result.error);

      session.data.accounts.exness = result.account;
      await persistSession();
      return getState();
    }

    case "REMOVE_ACCOUNT": {
      try {
        requireUnlocked();
      } catch (err) {
        return error(err.message);
      }
      if (message.broker !== "deriv" && message.broker !== "exness") {
        return error("Unknown broker.");
      }
      session.data.accounts[message.broker] = null;
      await persistSession();
      return getState();
    }

    default:
      return error("Unknown request.");
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch(() => {
      sendResponse(error("The request could not be completed."));
    });
  return true;
});

if (globalThis.chrome?.alarms) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === AUTO_LOCK_ALARM) {
      lockSession();
    }
  });
}
