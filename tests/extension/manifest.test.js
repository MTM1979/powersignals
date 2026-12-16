// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listFiles, validateExtension } from "../../scripts/extension-files.mjs";

const extensionDirectory = join(process.cwd(), "extension");
const manifest = JSON.parse(
  readFileSync(join(extensionDirectory, "manifest.json"), "utf8"),
);

describe("extension package", () => {
  it("has a Manifest V3 configuration with local-only storage", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions.slice().sort()).toEqual(["alarms", "storage"]);
    expect(manifest.permissions).not.toContain("tabs");
    expect(manifest.permissions).not.toContain("scripting");
    expect(manifest.host_permissions).toContain("https://*.deriv.com/*");
    expect(manifest.host_permissions).toContain("https://*.exness.com/*");
    expect(manifest.host_permissions).toContain("https://api.derivws.com/*");
    expect(manifest.host_permissions).not.toContain("https://ws.derivws.com/*");
    expect(manifest.host_permissions.some((value) => value.startsWith("wss://"))).toBe(
      false,
    );
    expect(manifest.host_permissions).not.toContain("<all_urls>");
    expect(manifest.host_permissions).toContain("http://127.0.0.1:8000/*");
    expect(manifest.host_permissions).toContain("ws://127.0.0.1:8000/*");
    const insecure = manifest.host_permissions.filter(
      (value) =>
        /^(http|ws):\/\//.test(value) &&
        !/^(http|ws):\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(value),
    );
    expect(insecure).toEqual([]);
    expect(manifest.background.type).toBe("module");
    expect(manifest.content_security_policy.extension_pages).toContain(
      "script-src 'self'",
    );
  });

  it("references only files that exist and never uses synced storage", () => {
    const result = validateExtension(extensionDirectory, manifest);
    expect(result.referenced).toContain("background.js");
    expect(result.referenced).toContain("popup.html");
    expect(result.referenced).toContain("content.js");
    expect(result.referenced).toContain("icons/icon128.png");
  });

  it("ships no credential-looking files or local environment files", () => {
    const names = listFiles(extensionDirectory).map((file) =>
      file.replaceAll("\\", "/"),
    );
    expect(names.some((name) => /\.env|secret|credential|\.pem$/i.test(name))).toBe(
      false,
    );
  });
});
