import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";
import { listFiles, validateExtension } from "./extension-files.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const extensionDirectory = join(root, "extension");
const outputDirectory = join(root, "dist-extension");
const manifestPath = join(extensionDirectory, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

validateExtension(extensionDirectory, manifest);

const files = listFiles(extensionDirectory);
const archive = {};

for (const file of files) {
  const name = relative(extensionDirectory, file).split(sep).join("/");
  archive[name] = [
    readFileSync(file),
    {
      level: 9,
      // Fixed timestamp so repeated packages are byte-for-byte reproducible.
      mtime: new Date("2024-01-01T00:00:00Z"),
    },
  ];
}

const zip = zipSync(archive, { level: 9 });
const fileName = `${manifest.name
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")}-${manifest.version}.zip`;
const zipPath = join(outputDirectory, fileName);

rmSync(outputDirectory, { recursive: true, force: true });
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(zipPath, zip);

console.log(
  `Packaged ${files.length} files into ${relative(root, zipPath)} (${(
    zip.byteLength / 1024
  ).toFixed(1)} kB).`,
);
console.log("Load extension/ unpacked for development, or distribute the zip.");
console.log(`Archive: ${basename(zipPath)}`);
