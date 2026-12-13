/**
 * Where AELI keeps its files.
 *
 * In development this is the project folder. In a packaged AELI.exe it is the
 * folder that holds the executable, so `data/`, `.env` and `web/dist/` live
 * next to the app and no install step is needed.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const exeName = basename(process.execPath).toLowerCase();
const runningWithBun = /^bun(\.exe)?$/.test(exeName);

/** True when this code runs inside a compiled executable. */
export const IS_PACKAGED = !runningWithBun || import.meta.url.includes("$bunfs");

/** Folder that holds `.env`, `data/`, `web/dist/` and the companion scripts. */
export const BASE_DIR = resolve(
  process.env.AELI_HOME || (IS_PACKAGED ? dirname(process.execPath) : join(import.meta.dir, "..")),
);

let envLoaded = false;

/**
 * Read KEY=VALUE lines from `.env` next to the app. A packaged exe does not
 * always load it on its own, so AELI reads it itself. Real environment
 * variables always win.
 */
export function loadEnvFile(file = join(BASE_DIR, ".env")): void {
  if (envLoaded) return;
  envLoaded = true;
  if (!existsSync(file)) return;
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile();
