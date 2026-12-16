# Windows 10 setup

This is the complete local setup for the PowerShell-based Windows 10 workflow: Node.js app, Python engine, SQLite storage and the unpacked extension. No administrator rights, Docker, WSL or paid data key are required for the default Deriv provider and the simulated mode.

## 1. Install Node.js

Use the version pinned in [`.nvmrc`](../.nvmrc) (currently `24.15.0`). The `package.json` engine range also accepts Node 22.22.2+ and Node 26+.

### Option A: nvm-windows

1. Install [nvm-windows](https://github.com/coreybutler/nvm-windows/releases).
2. Open a **new** PowerShell window.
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

Do not install Node.js with a global package manager or an unrelated toolchain bundle.

## 2. Install Python

The engine requires Python 3.11 or newer. Python 3.15 was used for the delivered test runs.

1. Install Python from [python.org](https://www.python.org/downloads/windows/). Tick **Add python.exe to PATH**.
2. Confirm in PowerShell:

```powershell
python --version
py --version
```

If `python` opens the Microsoft Store stub, use the `py` launcher instead, or disable the app execution alias for `python.exe` in Windows Settings.

## 3. Get the repository

```powershell
cd $HOME
git clone https://github.com/MTM1979/powersignals.git
cd powersignals
```

If Git is not installed, install it from [git-scm.com](https://git-scm.com/download/win) or download the repository ZIP and extract it.

## 4. Install the app dependencies

```powershell
npm ci
```

Use `npm ci`, not `npm install`, to respect the lockfile.

## 5. Create the engine virtual environment

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..
```

Confirm the engine imports:

```powershell
backend\.venv\Scripts\python.exe -c "import powersignals_engine, fastapi; print('engine ready')"
```

The `backend/.venv` directory and the SQLite database are ignored by Git. Do not commit them.

## 6. Configure the app

Copy the example environment file:

```powershell
Copy-Item .env.example .env
```

The only engine-related frontend setting is public:

```dotenv
VITE_ENGINE_URL=http://127.0.0.1:8000
```

Do not put API keys in `.env` files that Vite reads; anything prefixed `VITE_` is shipped to the browser. Provider keys belong in the engine process environment only.

## 7. Start the engine

From the repository root:

```powershell
npm run engine
```

Expected:

```text
Powersignals engine 2.0.0 listening on http://127.0.0.1:8000
Provider: deriv (live)
```

Useful checks in a second terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://127.0.0.1:8000/api/v1/engine
```

The engine stores candles and signals in `backend/data/powersignals.db`. It binds to localhost by default and never places an order.

### Offline or deterministic mode

```powershell
$env:POWERSIGNALS_PROVIDER = "simulated"
npm run engine
```

Every signal is labelled `simulated`. Clear the variable in a new shell to return to Deriv:

```powershell
Remove-Item Env:\POWERSIGNALS_PROVIDER
```

## 8. Start the app

In a second terminal:

```powershell
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The signal desks show the engine status panel, provider label, session, market overview and stream state.

Production preview:

```powershell
npm run build
npm run preview
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

## 9. Load the extension

1. Open `chrome://extensions` in Chrome or Edge.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select the `extension` folder in the repository.
5. Pin the extension and open the popup.

The extension requests only localhost HTTP/WebSocket access plus the existing Deriv account endpoints. It reads the engine snapshot from `http://127.0.0.1:8000` and falls back to the bundled demo snapshot when the engine is not running. Account credentials remain in the encrypted local vault, memory-only for the session.

## One documented startup path

Each session:

```powershell
cd $HOME\powersignals
npm run engine
# second terminal
npm run dev
```

That is the supported path. There is no background service, no scheduled task and no auto-start.

## Optional provider key

Twelve Data is a delayed REST-history adapter:

```powershell
$env:POWERSIGNALS_PROVIDER = "twelvedata"
$env:TWELVE_DATA_API_KEY = "<your-key>"
npm run engine
```

The key is read from the process environment only. No live Twelve Data verification was performed in this repository because no key was available.

## Running the tests

```powershell
# frontend
npm run typecheck
npm test

# backend
cd backend
.\.venv\Scripts\python.exe -m pytest -q
cd ..
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `npm run engine` says Python was not found | Create `backend/.venv` per step 5, or make `python` available on `PATH` |
| `ModuleNotFoundError: powersignals_engine` | Run from `backend/` with the venv Python, or use `npm run engine` |
| `TWELVE_DATA_API_KEY is required` | Set the key in the same PowerShell session, or use Deriv |
| Engine panel shows unreachable | Confirm `Invoke-RestMethod http://127.0.0.1:8000/health` succeeds and `VITE_ENGINE_URL` matches |
| Browser blocks the stream | The default CORS list includes `127.0.0.1:5173`, `localhost:5173`, `127.0.0.1:4173` and `localhost:4173`; add your origin to `POWERSIGNALS_CORS_ORIGINS` |
| Extension shows demo plans | Start the engine; the extension falls back when `http://127.0.0.1:8000/api/v1/engine` is unreachable |
| Port 8000 or 5173 already in use | Stop the other process or set `POWERSIGNALS_PORT` / pass a different Vite port |
| Signals missing for an instrument | Check the provider symbol, market session and rejection reasons in `/api/v1/market/overview` |

## Limitations

- Deriv public data is the only live source verified against a real endpoint, and only for a short tick/M1 check. Long-run uptime and reconnection under failure are unverified.
- No paid provider keys were available. Twelve Data is implemented but unverified live; Alpha Vantage and Polygon/Massive are not implemented.
- No verified economic calendar exists, so news filtering is shown as unavailable.
- No broker execution, account API key, deployment URL or commercial data licence is included.

See [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md), [SECURITY_AND_DATA_LICENSING.md](SECURITY_AND_DATA_LICENSING.md) and [windows-10-setup.md](windows-10-setup.md) for the demo-only guide.
