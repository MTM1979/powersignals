# Deployment

Powersignals has two deployable pieces with different trust models:

1. **The web app** is a static Vite/React build. Deploy it to an HTTPS static host with a client-side routing rewrite.
2. **The engine** is a local FastAPI process with SQLite. It is designed for localhost and has no authentication. Do not expose it directly to the internet; if you must reach it remotely, put it behind an authenticated TLS reverse proxy and restrict access.

There is no shared database, multi-user session or hosted signal service. The optional Chromium extension is distributed separately.

> Deploying the app does not make its signals live, verified or profitable. Keep the demo/delayed/live/simulated/historical labels and risk disclosures intact. A static deployment without the engine shows the demo feed unless a remote static feed is configured.

## Build

```bash
npm ci
npm run check
npm run build
```

The production output is `dist/`. The build is type-checked and includes the seven routes. `npm run check` also runs the automated tests; report only the checks you actually ran.

Preview the build locally:

```bash
npm run preview
```

## Static-host requirements

1. **Serve over HTTPS.** Do not deploy the app over plain HTTP.
2. **Rewrite unknown paths to `/index.html`.** The app uses client-side routing. A direct request to `/signals/crypto` must return the app shell, not a host 404.
3. **Serve from the origin root.** The router uses absolute paths. Deploying under a subpath requires a deliberate Vite `base` and router `basename` change; that is not configured by default.
4. **Set the security headers** in [HTTPS and security headers](https-security-headers.md).
5. **Cache hashed assets aggressively, but not `index.html`.** Vite fingerprints files under `assets/`. Use a short or no-cache policy for `index.html` so route updates are picked up.

## Feed configuration

The demo feed needs no configuration. To use the local engine, set:

```dotenv
VITE_ENGINE_URL=http://127.0.0.1:8000
```

The engine must be reachable from the browser that loads the app. A deployed HTTPS app cannot call `http://127.0.0.1:8000` from a visitor's machine unless that visitor runs the engine locally; browsers also treat mixed content differently. Choose one of these models deliberately:

- **Local use:** app and engine both on the same machine.
- **Static feed:** deploy the app and publish a signed/static JSON feed over HTTPS.
- **Remote engine:** expose the engine only behind an authenticated HTTPS proxy, add its origin to `POWERSIGNALS_CORS_ORIGINS`, and set `VITE_ENGINE_URL` to that HTTPS origin. Never expose the raw localhost service.

For a remote static feed instead of the engine:

```dotenv
VITE_SIGNAL_FEED_URL=https://signals.example.com/feed.json
VITE_SIGNAL_FEED_MODE=delayed
```

- Vite inlines `VITE_*` values into the public JavaScript bundle. Never put a secret there.
- The feed must be HTTPS and return JSON under 1 MB.
- A remote URL with mode `demo` produces a warning and keeps the demo feed.
- A non-demo mode without a URL falls back to demo with a warning.
- The feed operator is responsible for CORS if the feed is on another origin.
- See [the signal feed contract](signal-feed.md) for the payload shape.

Precedence: a configured static feed wins over the engine, which wins over the demo feed. Each signal keeps its declared mode.

If the feed or engine is on another origin, add it to `connect-src` in the CSP. Do not widen `script-src` to the feed origin.

## Host examples

### Netlify

`netlify.toml`:

```toml
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

Add the headers from [HTTPS and security headers](https-security-headers.md) under `[[headers]]`.

### Vercel

Use the Vite preset with build command `npm run build` and output directory `dist`. Add a rewrite from `/(.*)` to `/index.html` and configure the headers in `vercel.json`.

### Cloudflare Pages

Use build command `npm run build` and output directory `dist`. Add a `_redirects` file:

```text
/* /index.html 200
```

Set headers with a `_headers` file.

### IIS on Windows

1. Publish `dist/` to a site root.
2. Install the URL Rewrite module.
3. Add a rewrite rule that sends non-file, non-directory requests to `/index.html`.
4. Bind an HTTPS certificate.
5. Add the response headers in `web.config` or at the site level.

A minimal `web.config` rewrite:

```xml
<configuration>
  <system.webServer>
    <rewrite>
      <rules>
        <rule name="SPA fallback" stopProcessing="true">
          <match url=".*" />
          <conditions logicalGrouping="MatchAll">
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
            <add input="{REQUEST_FILENAME}" matchType="IsDirectory" negate="true" />
          </conditions>
          <action type="Rewrite" url="/index.html" />
        </rule>
      </rules>
    </rewrite>
  </system.webServer>
</configuration>
```

Do not enable directory browsing. Keep the site root limited to the built files.

### nginx

```nginx
server {
  listen 443 ssl;
  server_name signals.example.com;
  root /var/www/powersignals/dist;
  index index.html;

  location / {
    try_files $uri $uri/ /index.html;
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files $uri =404;
  }

  location = /index.html {
    add_header Cache-Control "no-cache";
  }
}
```

Add TLS and the security headers separately. The example is illustrative, not a complete hardened server configuration.

## Extension origin

The extension links to the app using `APP_URL` in [`extension/lib/config.js`](../extension/lib/config.js). Change it to the deployed HTTPS origin before packaging:

```js
export const APP_URL = "https://signals.example.com";
export const ENGINE_URL = "https://engine.example.com";
export const ENGINE_STREAM_URL =
  "wss://engine.example.com/api/v1/ws?channels=signals,engine";
```

The engine URLs must point at a host the browser can reach and must use HTTPS/WSS if the app is HTTPS. Localhost engine URLs only work on the same machine. Reload the extension after changing them. The extension is distributed separately as an unpacked folder or source zip; deploying the web app does not publish the extension to a browser store.

## CI

The repository workflow runs typecheck, tests, build and extension packaging. A green CI run proves those commands passed in that environment. It does not prove:

- Real Deriv availability, App ID acceptance, PAT scopes, OTP issuance, WebSocket connectivity or balance authorization
- Any Exness API behavior
- Feed authorship, freshness or performance
- A third-party security review

## Post-deployment verification

Follow [the production verification checklist](production-checklist.md). At minimum:

1. Open every one of the seven routes directly over HTTPS.
2. Confirm the SPA fallback returns the app for an unknown path.
3. Confirm the demo/delayed/live/simulated banner matches the configured feed.
4. Confirm an invalid feed shows an error rather than fabricated data.
5. Confirm the security headers are present.
6. Confirm the extension points at the deployed origin and still labels Exness unverified.
7. If a remote engine is used, confirm HTTPS/WSS, CORS for the app origin, and that the engine is not reachable without the proxy's authentication. Add the engine origin to the extension's host permissions and CSP `connect-src`.

## Rollback

Static hosts can roll back by redeploying a previous build artifact or commit. Because the app has no backend state, rollback does not migrate data. The extension vault is local to each browser profile and is not affected by a web-app rollback. A changed extension `APP_URL` requires reloading the extension.
