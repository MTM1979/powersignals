/**
 * Start the local quantitative engine with the backend virtual environment.
 *
 * Usage: npm run engine
 *
 * Environment variables are documented in backend/README.md and
 * docs/operations.md. The engine binds to 127.0.0.1 by default and never
 * places an order.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const backend = join(root, "backend");
const candidates =
  process.platform === "win32"
    ? [join(backend, ".venv", "Scripts", "python.exe")]
    : [join(backend, ".venv", "bin", "python")];
const python = candidates.find((candidate) => existsSync(candidate)) ?? "python";

if (!existsSync(join(backend, "powersignals_engine", "__main__.py"))) {
  console.error("The backend package is missing. Restore backend/powersignals_engine/.");
  process.exit(1);
}

const child = spawn(python, ["-m", "powersignals_engine"], {
  cwd: backend,
  env: process.env,
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(
    `Could not start the engine with "${python}". Create backend/.venv and install backend/requirements.txt first.`,
  );
  console.error(error.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`The engine stopped after signal ${signal}.`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
