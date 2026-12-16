import { APP_BOARD_PATH, APP_URL, AUTO_LOCK_MINUTES } from "./lib/config.js";
import { DerivConnection, validateExnessReference } from "./lib/brokers.js";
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
import { EngineFeed } from "./lib/engine.js";

const AUTO_LOCK_ALARM = "powersignals-auto-lock";
const AUTO_LOCK_MS = AUTO_LOCK_MINUTES * 60_000;

const SENSITIVE_REQUESTS = new Set([
  "GET_STATE",
  "GET_BROKER_STATUS",
  "CREATE_VAULT",
  "UNLOCK_VAULT",
  "LOCK_VAULT",
  "RESET_VAULT",
  "LINK_DERIV",
  "RETRY_DERIV",
  "DISCONNECT_DERIV",
  "LINK_EXNESS",
  "REMOVE_ACCOUNT",
]);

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
/** In-memory Deriv session. The token is never written to storage. */
let deriv = null;

/**
 * Optional local engine. Its snapshot is memory-only and disposable: a
 * suspended service worker rebuilds it from HTTP on the next request.
 */
const engineFeed = new EngineFeed({
  onChange: () => {
    try {
      chrome.runtime.sendMessage({ type: "ENGINE_SIGNALS_UPDATED" })?.catch?.(() => {});
    } catch {
      // No popup is open; the next GET_SIGNALS returns the current snapshot.
    }
  },
});

function error(message) {
  return { ok: false, error: message };
}

function disconnectedStatus() {
  return {
    broker: "deriv",
    state: "disconnected",
    authMode: "pat-otp",
    account: null,
    balance: null,
    balanceError: null,
    readOnly: true,
    tradingEnabled: false,
    connectedAt: null,
    lastMessageAt: null,
    attempts: 0,
    canRetry: false,
    error: null,
  };
}

function brokerStatus() {
  if (sessionExpired()) lockSession();
  return deriv ? deriv.getStatus() : disconnectedStatus();
}

function getDeriv() {
  if (!deriv) {
    deriv = new DerivConnection();
  }
  return deriv;
}

function closeDeriv() {
  if (deriv) {
    deriv.disconnect();
    deriv = null;
  }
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

function sessionExpired() {
  return Boolean(session && Date.now() > session.expiresAt);
}

function requireUnlocked() {
  if (sessionExpired()) {
    lockSession();
    throw new Error("The vault session expired. Unlock it again.");
  }
  if (!session) {
    throw new Error("Unlock the vault before changing a broker link.");
  }
  return session;
}

async function getState() {
  if (sessionExpired()) lockSession();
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
      expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
      deriv: brokerStatus(),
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
  closeDeriv();
  clearAutoLock();
}

function touchSession() {
  if (!session) return;
  session.expiresAt = Date.now() + AUTO_LOCK_MS;
  scheduleAutoLock();
}

async function persistSession() {
  requireUnlocked();
  const record = await readVaultRecord();
  if (!record) {
    throw new Error("The vault record is missing. Reset and create it again.");
  }
  const next = await resealVaultRecord(record, session.key, session.data);
  await writeVaultRecord(next);
  touchSession();
}

async function storeDerivAccount(account) {
  if (!session || sessionExpired() || !account) return false;
  session.data.accounts.deriv = account;
  await persistSession();
  return true;
}

function allowedSender(sender) {
  if (sender?.id && globalThis.chrome?.runtime?.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  return true;
}

function requireExtensionPage(sender) {
  // Content scripts carry a tab. Vault and broker-session messages must come
  // from the extension's own popup, never from a broker page.
  return !sender?.tab;
}

async function handleMessage(message, sender = {}) {
  if (!message || typeof message.type !== "string" || message.type.length > 40) {
    return error("Unknown request.");
  }
  if (!allowedSender(sender)) {
    return error("This sender is not allowed to use the extension.");
  }
  if (SENSITIVE_REQUESTS.has(message.type) && !requireExtensionPage(sender)) {
    return error("This request is only available in the extension popup.");
  }

  switch (message.type) {
    case "GET_STATE":
      return getState();

    case "GET_BROKER_STATUS":
      return { ok: true, broker: brokerStatus() };

    case "GET_SIGNALS": {
      const market = typeof message.market === "string" ? message.market : "all";
      if (market !== "all" && !(market in MARKET_LABELS)) {
        return error("Unknown market.");
      }

      const snapshot = await engineFeed.ensureFresh();
      if (snapshot) {
        engineFeed.start().catch(() => {});
        return {
          ok: true,
          source: "engine",
          signals:
            market === "all"
              ? snapshot.signals
              : snapshot.signals.filter((signal) => signal.market === market),
          marketLabels: MARKET_LABELS,
          appUrl: APP_URL,
          boardPath: APP_BOARD_PATH,
          engine: engineFeed.describe(),
        };
      }

      return {
        ok: true,
        source: "demo",
        signals: getSignals(market),
        marketLabels: MARKET_LABELS,
        appUrl: APP_URL,
        boardPath: APP_BOARD_PATH,
        engine: engineFeed.describe(),
      };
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
        session = {
          key: created.key,
          data: created.data,
          expiresAt: Date.now() + AUTO_LOCK_MS,
        };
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
        session = {
          key: unlocked.key,
          data: unlocked.data,
          expiresAt: Date.now() + AUTO_LOCK_MS,
        };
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
      lockSession();
      await clearVaultRecord();
      return getState();
    }

    case "LINK_DERIV": {
      try {
        requireUnlocked();
      } catch (err) {
        return error(err.message);
      }

      const connection = getDeriv();
      const result = await connection.connect(message.token, {
        appId: message.appId,
      });
      if (!result.ok) {
        // A failed first link has no visible session to retry, so do not keep
        // the PAT in worker memory. Established sessions retain it for retry.
        connection.disconnect();
        return error(result.error);
      }

      try {
        const stored = await storeDerivAccount(result.account);
        if (!stored) {
          connection.disconnect();
          return error("The vault locked before the Deriv session could be saved.");
        }
      } catch {
        connection.disconnect();
        return error("The Deriv session could not be sealed into the vault.");
      }

      return getState();
    }

    case "RETRY_DERIV": {
      try {
        requireUnlocked();
      } catch (err) {
        return error(err.message);
      }
      const connection = getDeriv();
      const result = await connection.retry();
      if (!result.ok) return error(result.error);
      try {
        const stored = await storeDerivAccount(result.account);
        if (!stored) {
          connection.disconnect();
          return error("The vault locked before the Deriv session could be saved.");
        }
      } catch {
        connection.disconnect();
        return error("The reconnected Deriv session could not be saved.");
      }
      return getState();
    }

    case "DISCONNECT_DERIV":
      closeDeriv();
      return getState();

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
      if (message.broker === "deriv") closeDeriv();
      session.data.accounts[message.broker] = null;
      await persistSession();
      return getState();
    }

    default:
      return error("Unknown request.");
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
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
