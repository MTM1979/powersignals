# HTTPS and security headers

The repository does not control the production host's response headers. These headers must be configured by the static host or reverse proxy. HTTPS is mandatory; the app has no server-side authentication, cookies or secrets, but the feed and the extension link still need transport integrity.

## Minimum production headers

```http
Strict-Transport-Security: max-age=31536000; includeSubDomains
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
```

### Why each one

| Header | Reason |
| --- | --- |
| `Strict-Transport-Security` | Forces HTTPS after the first successful visit. Only enable it when the host is permanently HTTPS-ready. |
| `Content-Security-Policy` | Restricts scripts to this origin, blocks framing, objects and base-tag hijacking. |
| `X-Content-Type-Options` | Stops MIME sniffing. |
| `Referrer-Policy` | Avoids leaking full URLs to external destinations. |
| `Permissions-Policy` | Disables browser capabilities the app does not use. |

### CSP notes

- `script-src 'self'` is compatible with the built Vite bundle. Do not add `'unsafe-eval'` or a CDN.
- `style-src 'self' 'unsafe-inline'` is required because the React UI uses inline style attributes for per-desk accents and chart layout. Removing `'unsafe-inline'` without replacing those styles will break the design.
- `img-src 'self' data:` covers bundled assets and inline data images.
- `font-src 'self'` covers the bundled font packages.
- If you configure a remote feed, add its exact HTTPS origin to `connect-src`, for example `connect-src 'self' https://signals.example.com`. Do not add it to `script-src`.
- `frame-ancestors 'none'` prevents the app from being framed. The extension overlay is not a frame; it runs in its own shadow DOM.
- `upgrade-insecure-requests` is safe for the production build. Omit it only if you intentionally support plain HTTP for a local-only deployment.

### Local development

The Vite dev server needs WebSocket access for hot reload. Do not copy the production CSP onto the dev server. If you add a dev CSP, include the local WebSocket origin, for example:

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:5173; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

## TLS

- Use a certificate from a public CA for a public hostname.
- Redirect HTTP to HTTPS at the host or proxy.
- Do not use a self-signed certificate for a public deployment.
- Keep TLS 1.2+; prefer TLS 1.3 where available.
- Do not terminate TLS at an untrusted middlebox that can read or modify the feed.

## Host examples

### Netlify `_headers` or `netlify.toml`

```toml
[[headers]]
  for = "/*"
  [headers.values]
    Strict-Transport-Security = "max-age=31536000; includeSubDomains"
    Content-Security-Policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
```

### nginx

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
```

### IIS `web.config`

```xml
<configuration>
  <system.webServer>
    <httpProtocol>
      <customHeaders>
        <add name="Strict-Transport-Security" value="max-age=31536000; includeSubDomains" />
        <add name="Content-Security-Policy" value="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" />
        <add name="X-Content-Type-Options" value="nosniff" />
        <add name="Referrer-Policy" value="strict-origin-when-cross-origin" />
        <add name="Permissions-Policy" value="camera=(), microphone=(), geolocation=(), payment=(), usb=()" />
      </customHeaders>
    </httpProtocol>
  </system.webServer>
</configuration>
```

## Verification

Use browser DevTools → **Network** → response headers, or:

```bash
curl -I https://signals.example.com/signals/forex
```

Confirm:

- The response is HTTPS and redirects HTTP to HTTPS.
- `Content-Security-Policy` is present and has no `'unsafe-eval'`.
- `Strict-Transport-Security` is present only when HTTPS is permanent.
- `X-Content-Type-Options: nosniff` is present.
- A direct route request returns the app shell, not a host error page.
- The feed origin, if any, appears in `connect-src` and nowhere in `script-src`.

## Extension CSP

The extension has its own Manifest V3 policy:

```json
{
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'"
  }
}
```

This is enforced by Chromium and is separate from the web host headers. Do not add remote script origins or `'unsafe-eval'` to the extension policy.

## What these headers do not fix

- A compromised host or browser profile
- A malicious or dishonest feed publisher
- A broker token with excessive scope
- A weak vault passphrase
- A third-party dependency compromise
- Misleading signal or performance claims

See [the security policy](../SECURITY.md) and [the production checklist](production-checklist.md).
