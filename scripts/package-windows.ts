/**
 * Build a self-contained Windows release.
 *
 * The result is a folder with AELI.exe, AELI-Laptop.exe, the interface and a
 * safe .env. It needs no Bun, no Node, no WSL and no administrator rights:
 * double-click "Start AELI.cmd" and the interface opens.
 *
 * Run: bun run package:win            (64-bit x64)
 *      bun run package:win -- --arm64 (Windows on ARM)
 */
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const arm = process.argv.includes("--arm64");
const target = arm ? "bun-windows-arm64" : "bun-windows-x64";
const OUT = join(ROOT, "release", arm ? "AELI-Windows-ARM64" : "AELI-Windows-x64");
const ZIP = `${OUT}.zip`;

async function run(command: string[], label: string): Promise<void> {
  console.log(`\n[${label}] ${command.join(" ")}`);
  const proc = Bun.spawn(command, { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) {
    console.error(`\n${label} failed with code ${code}.`);
    process.exit(code || 1);
  }
}

rmSync(OUT, { recursive: true, force: true });
rmSync(ZIP, { force: true });
mkdirSync(OUT, { recursive: true });

await run(["bun", "run", "build"], "interface");

// One executable per program. Bun compiles its own runtime into the file.
await run(
  ["bun", "build", "server/index.ts", "--compile", "--minify", `--target=${target}`, "--outfile", join(OUT, "AELI.exe")],
  "core",
);
await run(
  [
    "bun",
    "build",
    "companion/index.ts",
    "--compile",
    "--minify",
    `--target=${target}`,
    "--outfile",
    join(OUT, "AELI-Laptop.exe"),
  ],
  "companion",
);

// The interface is a real folder next to the exe, not inside it.
cpSync(join(ROOT, "web", "dist"), join(OUT, "web", "dist"), { recursive: true });

// The Windows action scripts stay editable next to the companion.
cpSync(join(ROOT, "companion", "ps"), join(OUT, "companion", "ps"), { recursive: true });

// The local model setup runs without Bun: plain PowerShell next to the exe.
copyFileSync(join(ROOT, "scripts", "setup-local-model.ps1"), join(OUT, "setup-local-model.ps1"));
copyFileSync(join(ROOT, "docs", "OPENJARVIS.md"), join(OUT, "OPENJARVIS.md"));

// A safe default configuration. The keyless provider needs no account.
const envExample = readFileSync(join(ROOT, ".env.example"), "utf8").replace(/^\[TEMPLATE\]\r?\n/, "");
writeFileSync(join(OUT, ".env"), envExample.replace(/\r?\n/g, "\r\n"), "utf8");

copyFileSync(join(ROOT, "README.md"), join(OUT, "README.md"));

const install = `AELI - how to start

1. Open "Start AELI.cmd"
2. Wait for the browser page at http://127.0.0.1:8787
3. Create your account

Keep the AELI window open. Close it to stop AELI.
No Bun, Node, WSL or administrator rights are needed.

For fast answers that run on this laptop:
- Run "Setup Local Model.cmd" once. It installs Ollama and the Qwen3.5
  model that fits this laptop (about 2.2 GB on 16 GB of memory).
- Until then, AELI uses the free cloud model in .env. It is slower.

To let AELI control this laptop:
- In AELI: menu > Devices > Create pairing code
- Run "Start Laptop Companion.cmd" and type the code

Your data is in the data folder. Delete the folder to remove AELI.

AELI is not code-signed. If Windows shows SmartScreen, choose
"More info" and then "Run anyway".

If something does not work:
- Browser did not open: open http://127.0.0.1:8787 yourself.
- Port busy: set AELI_PORT=8788 in .env and restart.
- Voice needs Microsoft Edge or Chrome and an internet connection.
- Keep the web folder next to AELI.exe.
`;
writeFileSync(join(OUT, "INSTALL.txt"), install.replace(/\n/g, "\r\n"), "utf8");

const launcher = `@echo off
title AELI
cd /d "%~dp0"
if not exist "AELI.exe" (
  echo AELI.exe is missing from this folder.
  pause
  exit /b 1
)
echo Starting AELI. The browser opens in a few seconds.
echo Keep the AELI window open. Close it to stop AELI.
start "AELI" "%~dp0AELI.exe"
timeout /t 3 /nobreak >nul
exit /b 0
`;
writeFileSync(join(OUT, "Start AELI.cmd"), launcher.replace(/\n/g, "\r\n"), "utf8");

const companionLauncher = `@echo off
title AELI - this laptop
cd /d "%~dp0"
if not exist "AELI-Laptop.exe" (
  echo AELI-Laptop.exe is missing from this folder.
  pause
  exit /b 1
)
if exist "%~dp0data\\companion.json" (
  echo This laptop is already paired. Connecting...
  "%~dp0AELI-Laptop.exe" --server http://127.0.0.1:8787
) else (
  set /p CODE=Enter the 6-digit pairing code from AELI Devices: 
  "%~dp0AELI-Laptop.exe" --server http://127.0.0.1:8787 --code %CODE%
)
echo.
echo The laptop companion stopped. Press any key to close.
pause >nul
`;
writeFileSync(join(OUT, "Start Laptop Companion.cmd"), companionLauncher.replace(/\n/g, "\r\n"), "utf8");

const modelLauncher = `@echo off
title AELI - setup local model
cd /d "%~dp0"
if not exist "setup-local-model.ps1" (
  echo setup-local-model.ps1 is missing from this folder.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-local-model.ps1"
echo.
pause >nul
`;
writeFileSync(join(OUT, "Setup Local Model.cmd"), modelLauncher.replace(/\n/g, "\r\n"), "utf8");

const sizeMb = (path: string) => `${(statSync(path).size / 1024 / 1024).toFixed(1)} MB`;
console.log(`\nRelease folder: ${OUT}`);
console.log(`  AELI.exe        ${sizeMb(join(OUT, "AELI.exe"))}`);
console.log(`  AELI-Laptop.exe ${sizeMb(join(OUT, "AELI-Laptop.exe"))}`);

// Compress with the Windows built-in zip tool.
const zip = Bun.spawn(
  [
    "powershell.exe",
    "-NoProfile",
    "-Command",
    `Compress-Archive -Path '${OUT}' -DestinationPath '${ZIP}' -Force`,
  ],
  { stdout: "inherit", stderr: "inherit" },
);
if ((await zip.exited) !== 0) console.error("The zip could not be made. The folder is still ready.");
else console.log(`  Zip             ${ZIP} (${sizeMb(ZIP)})`);
console.log("\nDone. Copy the folder to the Windows laptop and run Start AELI.cmd.");
