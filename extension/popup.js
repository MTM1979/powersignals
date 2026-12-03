import { APP_BOARD_PATH, APP_URL } from "./lib/config.js";
import {
  MARKET_LABELS,
  formatPlan,
  formatPrice,
  statusLabel,
} from "./lib/signals.js";

const view = document.getElementById("view");
const vaultChip = document.getElementById("vault-chip");
const toastEl = document.getElementById("toast");
const openApp = document.getElementById("open-app");
const tabs = [...document.querySelectorAll(".popup-tab")];

const state = {
  tab: "signals",
  market: "all",
  loading: true,
  busy: false,
  error: "",
  signals: [],
  marketLabels: { ...MARKET_LABELS },
  vault: {
    hasVault: false,
    unlocked: false,
    accounts: { deriv: null, exness: null },
    autoLockMinutes: 30,
  },
  form: {
    passphrase: "",
    confirm: "",
    token: "",
    reference: "",
    server: "",
  },
};

let toastTimer;

function send(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            error: "The background service is unavailable. Reopen the popup.",
          });
          return;
        }
        resolve(response ?? { ok: false, error: "No response from the extension." });
      });
    } catch {
      resolve({
        ok: false,
        error: "The extension was reloaded. Close and reopen the popup.",
      });
    }
  });
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;

    if (key === "class") {
      node.className = value;
    } else if (key === "text") {
      node.textContent = value;
    } else if (key === "on") {
      for (const [event, handler] of Object.entries(value)) {
        node.addEventListener(event, handler);
      }
    } else if (key === "attrs") {
      for (const [attr, attrValue] of Object.entries(value)) {
        if (attrValue === false || attrValue == null) continue;
        node.setAttribute(attr, attrValue === true ? "" : String(attrValue));
      }
    } else if (key in node) {
      node[key] = value;
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  return node;
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2600);
}

function statusTone(status) {
  if (status === "active") return "active";
  return status === "sl" ? "loss" : "win";
}

function vaultChipState() {
  if (state.loading) return { key: "loading", label: "Loading" };
  if (!state.vault.hasVault) return { key: "empty", label: "No vault" };
  if (state.vault.unlocked) return { key: "unlocked", label: "Unlocked" };
  return { key: "locked", label: "Locked" };
}

function errorNode() {
  if (!state.error) return null;
  return h("div", { class: "form-error", attrs: { role: "alert" }, text: state.error });
}

function securityList() {
  return h(
    "div",
    { class: "security-list" },
    h("span", { text: "PBKDF2-SHA-256 with 310,000 iterations and a random salt." }),
    h("span", { text: "AES-256-GCM encryption with a fresh IV on every save." }),
    h("span", { text: "chrome.storage.local only. Synced storage is never used." }),
    h("span", { text: "The passphrase and derived key are never stored." }),
  );
}

function field(label, key, options = {}) {
  const {
    type = "text",
    placeholder = "",
    autocomplete = "off",
    inputmode,
  } = options;

  return h(
    "label",
    { class: "field" },
    h("span", { text: label }),
    h("input", {
      type,
      value: state.form[key],
      placeholder,
      autocomplete,
      inputmode,
      spellcheck: false,
      on: {
        input: (event) => {
          state.form[key] = event.target.value;
        },
      },
    }),
  );
}

function submitButton(label) {
  return h(
    "button",
    { class: "btn", type: "submit", disabled: state.busy },
    state.busy ? "Working…" : label,
  );
}

async function run(task) {
  if (state.busy) return;
  state.busy = true;
  state.error = "";
  render();

  try {
    const result = await task();
    if (!result?.ok) {
      state.error = result?.error ?? "The request could not be completed.";
    } else if (result.state) {
      state.vault = result.state;
    }
  } catch {
    state.error = "The request could not be completed.";
  } finally {
    state.busy = false;
    render();
  }
}

function renderSignals() {
  const filters = [["all", "All"], ...Object.entries(state.marketLabels)];
  const chips = h(
    "div",
    {
      class: "market-chips",
      attrs: { role: "group", "aria-label": "Filter signals by market" },
    },
    filters.map(([key, label]) =>
      h(
        "button",
        {
          type: "button",
          class: `market-chip${state.market === key ? " is-active" : ""}`,
          attrs: { "aria-pressed": state.market === key },
          on: {
            click: () => {
              state.market = key;
              render();
            },
          },
        },
        label,
      ),
    ),
  );

  let list;

  if (state.loading) {
    list = h(
      "div",
      { class: "signal-list" },
      Array.from({ length: 4 }, (_, index) =>
        h("div", { class: "loading-line", key: index }),
      ),
    );
  } else {
    const signals =
      state.market === "all"
        ? state.signals
        : state.signals.filter((signal) => signal.market === state.market);

    list =
      signals.length === 0
        ? h(
            "div",
            { class: "empty-panel" },
            h("strong", { text: "No demo plans for this market" }),
            h("span", { text: "Choose another filter." }),
          )
        : h(
            "div",
            { class: "signal-list" },
            signals.map((signal) => signalRow(signal)),
          );
  }

  return [
    h(
      "div",
      { class: "view-head" },
      h(
        "div",
        {},
        h("h1", { text: "Latest demo plans" }),
        h("p", {
          text: `${state.signals.length || "—"} illustrative plans · fixed entry, stop and four targets`,
        }),
      ),
    ),
    h(
      "div",
      { class: "view-note" },
      h("strong", { text: "Demo feed." }),
      " Sample data, not live prices or an execution record. Every order is manual.",
    ),
    errorNode(),
    chips,
    list,
  ];
}

function signalRow(signal) {
  const tone = statusTone(signal.status);

  const copy = h(
    "button",
    {
      type: "button",
      class: "copy-btn",
      attrs: { "aria-label": `Copy ${signal.symbol} plan` },
      on: {
        click: async () => {
          const text = formatPlan(signal);
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            const area = document.createElement("textarea");
            area.value = text;
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.append(area);
            area.select();
            document.execCommand("copy");
            area.remove();
          }
          toast("Plan copied. Place the order manually.");
        },
      },
    },
    "Copy plan",
  );

  return h(
    "article",
    { class: "signal-row", attrs: { "aria-label": `${signal.symbol} ${signal.side} plan` } },
    h(
      "div",
      { class: "signal-row-top" },
      h("span", { class: `side side--${signal.side.toLowerCase()}`, text: signal.side }),
      h("strong", { text: signal.symbol }),
      h("span", { class: "tf", text: signal.timeframe }),
      h("span", {
        class: `signal-status signal-status--${tone}`,
        text: statusLabel(signal.status),
      }),
    ),
    h(
      "div",
      { class: "signal-levels" },
      h("span", {}, "Entry", h("strong", { text: formatPrice(signal.entry, signal.precision) })),
      h("span", {}, "Stop", h("strong", { text: formatPrice(signal.stop, signal.precision) })),
      h(
        "span",
        {},
        "TP1",
        h("strong", { text: formatPrice(signal.targets[0], signal.precision) }),
      ),
      h("span", {}, "Updated", h("strong", { text: signal.updated })),
    ),
    h(
      "div",
      { class: "signal-row-foot" },
      h("span", { class: "signal-id", text: `${signal.id} · demo` }),
      copy,
    ),
  );
}

function createVaultCard() {
  const submit = async (event) => {
    event.preventDefault();
    if (state.form.passphrase !== state.form.confirm) {
      state.error = "The passphrases do not match.";
      render();
      return;
    }
    await run(async () => {
      const result = await send({
        type: "CREATE_VAULT",
        passphrase: state.form.passphrase,
      });
      if (result.ok) {
        state.form.passphrase = "";
        state.form.confirm = "";
        toast("Vault created and unlocked.");
      }
      return result;
    });
  };

  return h(
    "form",
    { class: "form-card", on: { submit } },
    h("h1", { text: "Create a local vault" }),
    h("p", {
      text: "Seal broker references in this browser profile. The passphrase is never stored, so only you can unlock the vault.",
    }),
    field("Passphrase", "passphrase", {
      type: "password",
      placeholder: "At least 10 characters",
      autocomplete: "new-password",
    }),
    field("Confirm passphrase", "confirm", {
      type: "password",
      placeholder: "Repeat the passphrase",
      autocomplete: "new-password",
    }),
    errorNode(),
    h("div", { class: "form-actions" }, submitButton("Create vault")),
    securityList(),
  );
}

function unlockCard() {
  const submit = async (event) => {
    event.preventDefault();
    await run(async () => {
      const result = await send({
        type: "UNLOCK_VAULT",
        passphrase: state.form.passphrase,
      });
      if (result.ok) {
        state.form.passphrase = "";
        toast("Vault unlocked for this session.");
      }
      return result;
    });
  };

  return h(
    "div",
    {},
    h(
      "form",
      { class: "form-card", on: { submit } },
      h("h1", { text: "Unlock your vault" }),
      h("p", {
        text: "The derived key lives in the background service worker only. Locking or restarting the worker requires the passphrase again.",
      }),
      field("Passphrase", "passphrase", {
        type: "password",
        placeholder: "Vault passphrase",
        autocomplete: "current-password",
      }),
      errorNode(),
      h(
        "div",
        { class: "form-actions" },
        submitButton("Unlock"),
        h(
          "button",
          {
            type: "button",
            class: "link-button",
            on: {
              click: async () => {
                if (
                  !confirm(
                    "Reset the vault? This permanently deletes the encrypted broker labels in this browser profile.",
                  )
                ) {
                  return;
                }
                await run(async () => {
                  const result = await send({ type: "RESET_VAULT" });
                  if (result.ok) toast("Vault reset. Create a new one to relink.");
                  return result;
                });
              },
            },
          },
          "Reset vault",
        ),
      ),
      h("p", {
        class: "form-hint",
        text: `A ${state.vault.autoLockMinutes}-minute auto-lock alarm runs while the vault is unlocked. The key is also dropped whenever the background service worker stops.`,
      }),
    ),
  );
}

function accountCard(broker, account) {
  const isDeriv = broker === "deriv";
  const label = isDeriv ? "Deriv" : "Exness";

  if (!account) {
    return h(
      "div",
      { class: "account-card" },
      h(
        "div",
        { class: "account-head" },
        h("strong", { text: label }),
        h("span", { class: "account-badge account-badge--empty", text: "Not linked" }),
      ),
      h("p", {
        class: "form-hint",
        text: isDeriv
          ? "Verify a Deriv API token to store the account label."
          : "Add a local account reference. It is never verified online.",
      }),
    );
  }

  return h(
    "div",
    { class: "account-card" },
    h(
      "div",
      { class: "account-head" },
      h("strong", { text: label }),
      h("span", {
        class: `account-badge ${
          account.verified ? "account-badge--verified" : "account-badge--local"
        }`,
        text: account.verified ? "API verified" : "Unverified",
      }),
    ),
    h(
      "div",
      { class: "account-detail" },
      h("span", {}, "Account ", h("strong", { text: account.accountId })),
      account.currency
        ? h("span", {}, "Currency ", h("strong", { text: account.currency }))
        : null,
    ),
    account.server
      ? h(
          "div",
          { class: "account-detail" },
          h("span", {}, "Server ", h("strong", { text: account.server })),
        )
      : null,
    h(
      "div",
      { class: "account-actions" },
      h("span", {
        class: "account-mode",
        text: account.verified
          ? "API label · token discarded"
          : "Local reference · no Exness API",
      }),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--small btn--ghost",
          on: {
            click: async () => {
              if (!confirm(`Remove the ${label} link from the encrypted vault?`)) return;
              await run(async () => {
                const result = await send({ type: "REMOVE_ACCOUNT", broker });
                if (result.ok) toast(`${label} link removed.`);
                return result;
              });
            },
          },
        },
        "Remove",
      ),
    ),
  );
}

function derivativeForm() {
  const submit = async (event) => {
    event.preventDefault();
    await run(async () => {
      const result = await send({ type: "LINK_DERIV", token: state.form.token });
      if (result.ok) {
        state.form.token = "";
        toast("Deriv token verified. Only the account label was saved.");
      }
      return result;
    });
  };

  return h(
    "details",
    { class: "form-card" },
    h("summary", { text: "Add or replace the Deriv link" }),
    h("p", {
      text: "Create a Deriv API token with the narrowest scope available, preferably read-only. The token is checked once over the public WebSocket endpoint and then discarded.",
    }),
    h(
      "form",
      { on: { submit } },
      field("Deriv API token", "token", {
        type: "password",
        placeholder: "Paste an API token",
        autocomplete: "off",
      }),
      errorNode(),
      h("div", { class: "form-actions" }, submitButton("Verify & save")),
      h("p", {
        class: "form-hint",
        text: "Never paste your Deriv password. This form accepts an API token, not a login.",
      }),
    ),
  );
}

function exnessForm() {
  const submit = async (event) => {
    event.preventDefault();
    await run(async () => {
      const result = await send({
        type: "LINK_EXNESS",
        reference: state.form.reference,
        server: state.form.server,
      });
      if (result.ok) {
        state.form.reference = "";
        state.form.server = "";
        toast("Exness reference saved locally as unverified.");
      }
      return result;
    });
  };

  return h(
    "details",
    { class: "form-card" },
    h("summary", { text: "Add or replace the Exness reference" }),
    h("p", {
      text: "Exness does not provide a verified public retail API for this use case. This stores a local label only; it does not connect to your account.",
    }),
    h(
      "form",
      { on: { submit } },
      h(
        "div",
        { class: "field-row" },
        field("Account reference", "reference", { placeholder: "e.g. 12345678" }),
        field("Server label (optional)", "server", { placeholder: "e.g. Exness-MT5Real" }),
      ),
      errorNode(),
      h("div", { class: "form-actions" }, submitButton("Save local reference")),
      h("p", {
        class: "form-hint",
        text: "No password, no investor password, no network request. The entry is marked unverified everywhere it appears.",
      }),
    ),
  );
}

function renderAccounts() {
  if (state.loading) {
    return [
      h("div", { class: "loading-line" }),
      h("div", { class: "loading-line" }),
      h("div", { class: "loading-line" }),
    ];
  }

  if (!state.vault.hasVault) {
    return [createVaultCard()];
  }

  if (!state.vault.unlocked) {
    return [unlockCard()];
  }

  return [
    h(
      "div",
      { class: "view-head" },
      h(
        "div",
        {},
        h("h1", { text: "Broker links" }),
        h("p", { text: "Two explicit paths. One is verified; one is a local label." }),
      ),
    ),
    errorNode(),
    accountCard("deriv", state.vault.accounts?.deriv),
    derivativeForm(),
    accountCard("exness", state.vault.accounts?.exness),
    exnessForm(),
    h(
      "div",
      { class: "vault-actions" },
      h("small", {
        text: `${state.vault.autoLockMinutes}-minute auto-lock alarm. The key clears if the worker stops.`,
      }),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--small btn--ghost",
          on: {
            click: async () => {
              await run(async () => {
                const result = await send({ type: "LOCK_VAULT" });
                if (result.ok) toast("Vault locked.");
                return result;
              });
            },
          },
        },
        "Lock now",
      ),
    ),
  ];
}

function render() {
  const chip = vaultChipState();
  vaultChip.dataset.state = chip.key;
  vaultChip.textContent = chip.label;

  for (const tab of tabs) {
    const active = tab.dataset.tab === state.tab;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  }

  view.setAttribute(
    "aria-labelledby",
    state.tab === "signals" ? "tab-signals" : "tab-accounts",
  );

  const nodes = state.tab === "signals" ? renderSignals() : renderAccounts();
  view.replaceChildren(...nodes.filter(Boolean));
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    state.tab = tab.dataset.tab;
    state.error = "";
    render();
  });
}

openApp.href = `${APP_URL}${APP_BOARD_PATH}`;

render();

Promise.all([
  send({ type: "GET_STATE" }),
  send({ type: "GET_SIGNALS", market: "all" }),
]).then(([stateResult, signalResult]) => {
  if (stateResult.ok) state.vault = stateResult.state;
  if (signalResult.ok) {
    state.signals = signalResult.signals;
    state.marketLabels = signalResult.marketLabels;
  }
  if (!stateResult.ok && !signalResult.ok) {
    state.error = stateResult.error ?? "Could not reach the background service.";
  }
  state.loading = false;
  render();
});
