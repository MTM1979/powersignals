# Contributing to Powersignals

Powersignals is a demonstration signal desk and a read-only broker companion. Contributions are welcome when they preserve that scope and keep the limitations explicit.

## Before you start

- Read [the security policy](SECURITY.md) and [the broker integration limits](docs/broker-integrations.md).
- Do not add order entry, position management, transfers, withdrawals or automatic trading.
- Do not add an Exness integration unless you can cite documented, authorized behavior and a maintainer has agreed to the scope first.
- Do not claim that a signal, feed, broker permission or test result is verified unless you actually verified it.
- Never commit real broker credentials, tokens, passphrases, `.env` files or screenshots containing them.

## Development setup

Use the Node version in [`.nvmrc`](.nvmrc) and the npm version declared by `packageManager` if present.

```bash
npm ci
npm run dev
```

The app runs at <http://127.0.0.1:5173>. The extension is loaded unpacked from `extension/` in a Chromium browser. See [Windows 10 setup](docs/windows-10-setup.md) if you are new to the toolchain.

## Checks

Run the checks relevant to your change:

```bash
npm run typecheck
npm test
npm run build
npm run extension:package
```

`npm run check` runs typecheck, tests and build together. A pull request should state which checks actually ran. Do not report a check that you did not execute.

For feed or dashboard changes, also review [the feed contract](docs/signal-feed.md). For extension changes, also review [the extension guide](docs/extension.md) and the manual verification checklist there.

## What to test

Preserve or add coverage for:

- All seven routes and the redirect behavior
- Dashboard loading, error, empty and filtered states
- Invalid, duplicate, future-dated and geometrically invalid signals
- WAIT ideas with no levels
- Remote feed failure, unreadable JSON and size limits
- Demo/delayed/live labelling and UTC age
- Vault encryption, wrong passphrase, tamper detection and lock/reset
- Locked-vault enforcement and sender restrictions
- Deriv authorization errors, timeouts, balance scope handling, disconnect and reconnection
- Exness local-reference validation and unverified labelling
- Manifest permissions, CSP, no synced storage and no string-evaluated code

Tests use simulated sockets and feeds. They do not prove real provider behavior.

## Data honesty

- Bundled signals are deterministic demo data. Keep them labelled.
- A remote feed's `mode` is the operator's declaration. Do not describe it as independently verified.
- Never fabricate a live price, fill, balance, performance figure or broker permission.
- Keep the demo track record visibly separate from any claimed live result.
- A `WAIT` idea must not carry entry, stop or take-profit levels.

## Extension security rules

- Keep Manifest V3.
- Keep permissions minimal. Do not add `tabs`, `scripting`, `cookies`, `webRequest`, `downloads`, `management`, `<all_urls>` or trading permissions without a documented need and maintainer review.
- Keep the extension-page CSP at `script-src 'self'; object-src 'self'`.
- Do not add remote code, `eval`, `new Function` or runtime dependencies.
- Do not write credentials to `chrome.storage.sync` or any plaintext storage.
- Do not persist a Deriv token. Keep it in worker memory only and drop it on disconnect, lock, worker restart or failed authorization.
- Keep content scripts unable to read vault state or change broker links.
- Treat broker responses as untrusted input. Parse JSON defensively, limit lengths and never render provider text as HTML.
- Do not scrape or click broker pages.

## Code and documentation

- Keep changes consistent with the existing TypeScript, React and plain-JavaScript style.
- Keep the canonical signal shape in `src/signals/schema.ts` as the single source of truth.
- Normalize at the boundary that owns the data. Do not add downstream repairs for malformed input.
- Update documentation when behavior, configuration, permissions or limitations change.
- Use relative links in Markdown and keep route counts at seven.
- Do not commit `dist/`, `dist-extension/`, `node_modules/`, local `.env` files or generated archives.

## Commits and pull requests

Use Conventional Commit subjects, for example:

```text
feat: add read-only Deriv balance session
fix: reject WAIT ideas with entry levels
docs: document Windows 10 setup
```

In a pull request, describe:

- The concrete problem
- The observable result
- The approach and any trade-offs
- The checks that actually ran
- What remains unverified, especially real broker or feed behavior

Keep the risk and demo disclosures intact. Do not present this project as a production brokerage integration.

## Reporting issues

Use the repository issue tracker for reproducible defects and documentation gaps. Do not include live credentials. For a suspected vulnerability, follow [SECURITY.md](SECURITY.md) and report privately.

When reporting a feed or signal issue, include the smallest useful sample, the expected validation result and the observed result. Distinguish observed behavior from a hypothesis.
