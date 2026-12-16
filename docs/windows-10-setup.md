# Windows 10 setup (demo only)

> This page covers the static demo app and extension without the Python engine. For the full 2.0.0 setup, including the engine, provider configuration and SQLite storage, use [WINDOWS_10_SETUP.md](WINDOWS_10_SETUP.md).

This guide gets the demo app and the unpacked Chromium extension running on Windows 10 without administrator rights.

## 1. Install Node.js

Use the version pinned in [`.nvmrc`](../.nvmrc) (currently `24.15.0`). Either method works:

### Option A: nvm-windows

1. Install [nvm-windows](https://github.com/coreybutler/nvm-windows/releases).
2. Open a new PowerShell window.
3. Install and select the pinned version:

```powershell
nvm install 24.15.0
nvm use 24.15.0
node --version
npm --version
```

### Option B: official installer

Install the 64-bit Node.js 24.15.0 MSI from the official Node.js download page, then confirm:

```powershell
node --version
npm --version
```

Do not install Node.js with `sudo`, a global package manager or an unrelated toolchain bundle. The project does not need Java, Python, Docker or a broker terminal.

## 2. Get the repository

```powershell
cd $HOME
git clone https://github.com/MTM1979/powersignals.git
cd powersignals
```

If Git is not installed, download the repository ZIP from GitHub and extract it to a normal user folder such as `C:\Users\<you>\powersignals`. Avoid OneDrive-synced folders if file locking causes problems.

## 3. Install dependencies

```powershell
npm ci
```

Use `npm ci`, not `npm install`, when you want the committed lockfile. The install writes only to the repository's `node_modules/`.

If PowerShell blocks `npm.ps1`, use one of these:

```powershell
npm.cmd ci
```

or, for the current user only:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Do not change the machine-wide execution policy just for this project.

## 4. Run the app

```powershell
npm run dev
```

Open <http://127.0.0.1:5173>. The root redirects to the forex desk. Stop the server with `Ctrl+C`.

Production build:

```powershell
npm run check
npm run build
npm run preview
```

`npm run preview` serves the built app at <http://127.0.0.1:4173>.

## 5. Load the extension

1. Keep the app running at `http://127.0.0.1:5173`, or edit `APP_URL` in `extension\lib\config.js` to your deployed origin.
2. Open Chrome, Edge, Brave or Opera.
3. Go to `chrome://extensions` (or `edge://extensions`, `brave://extensions`, `opera://extensions`).
4. Turn on **Developer mode**.
5. Choose **Load unpacked** and select the `extension` folder inside the repository.
6. Pin the Powersignals icon to the toolbar.
7. After editing extension files, press **Reload** on the extensions page.

The extension has no build step. Do not point **Load unpacked** at `dist/` or the repository root; select the `extension\` folder itself.

## 6. Package the extension

```powershell
npm run extension:package
```

The archive is written to `dist-extension\`. It is a source archive for manual installation or review, not a signed store package.

## 7. Verify the install

```powershell
npm run typecheck
npm test
npm run build
npm run extension:package
```

The suite uses simulated sockets and feeds. It does not prove real Deriv or Exness behavior. See the manual checklist in [the extension guide](extension.md#manual-verification-checklist).

## Common issues

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Unsupported engine` or odd test failures | Wrong Node version | `nvm use 24.15.0`, then reopen the terminal and run `npm ci` again |
| `npm.ps1 cannot be loaded` | PowerShell execution policy | Use `npm.cmd` or set `RemoteSigned` for the current user |
| `EPERM` or file-lock errors | OneDrive, antivirus or another process | Move the checkout to a local folder, close editors, retry |
| Port 5173 already in use | Another dev server | Stop it, or run `npm run dev -- --port 5174` |
| Extension popup cannot reach the app | `APP_URL` mismatch | Edit `extension/lib/config.js`, reload the extension |
| `Load unpacked` rejects the folder | Wrong folder selected | Select the `extension` folder, not the repository root |
| Blank page after a direct route request in production | Missing SPA fallback | Configure the host rewrite described in [deployment](deployment.md) |
| Browser blocks the extension after an update | Manifest or CSP error | Open `chrome://extensions`, read the error, reload |

## Antivirus and firewall

- The app binds to `127.0.0.1` only. It does not need an inbound firewall rule.
- The extension connects outbound to `https://api.derivws.com` and the OTP WebSocket it returns only when you link a Deriv App ID and PAT.
- No broker password, investor password or one-time code is needed.
- Windows Defender or a third-party antivirus may scan `node_modules/`; excluding the repository is optional and is a local trust decision. Do not exclude your whole user profile.

## Files and secrets

- `.env` is ignored by Git. `.env.example` is the committed template.
- The app needs no secrets to run in demo mode.
- The extension vault is stored in the browser profile, not in the repository.
- Never commit a broker token, passphrase or real account number.

## Uninstall

1. Remove the extension from the browser's extensions page.
2. Delete the repository folder.
3. Remove the Node version with `nvm uninstall 24.15.0` if it is no longer needed.

Removing the extension or the repository does not remove an encrypted vault from the browser profile. Use the extension's **Reset vault** action first if you want to delete it.
