import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Recursively list files beneath a directory, skipping hidden files.
 * @param {string} directory
 * @param {string[]} [files]
 * @returns {string[]}
 */
export function listFiles(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      listFiles(fullPath, files);
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Check that every path referenced by the manifest exists and that the
 * extension source never reaches for synced storage.
 * @param {string} directory
 * @param {object} manifest
 */
export function validateExtension(directory, manifest) {
  const referenced = new Set();
  const add = (value) => {
    if (typeof value === "string") referenced.add(value.replaceAll("\\", "/"));
  };

  add(manifest.background?.service_worker);
  add(manifest.action?.default_popup);
  for (const path of Object.values(manifest.icons ?? {})) add(path);
  for (const path of Object.values(manifest.action?.default_icon ?? {})) add(path);

  for (const script of manifest.content_scripts ?? []) {
    for (const path of script.js ?? []) add(path);
    for (const path of script.css ?? []) add(path);
  }

  for (const path of referenced) {
    const fullPath = join(directory, path);
    try {
      if (!statSync(fullPath).isFile()) {
        throw new Error(`Manifest reference is not a file: ${path}`);
      }
    } catch {
      throw new Error(`Manifest references a missing file: ${path}`);
    }
  }

  for (const file of listFiles(directory)) {
    if (!file.endsWith(".js")) continue;
    const source = readFileSync(file, "utf8");
    if (/chrome\.storage\.sync/.test(source)) {
      throw new Error(
        `${relative(process.cwd(), file).split(sep).join("/")} uses chrome.storage.sync`,
      );
    }
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(source)) {
      throw new Error(
        `${relative(process.cwd(), file).split(sep).join("/")} evaluates strings as code`,
      );
    }
  }

  return { referenced: [...referenced] };
}
