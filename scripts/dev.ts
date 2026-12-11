/**
 * Start the AELI core and the interface together, in development.
 * The interface runs on Vite and proxies /api and /ws to the Bun core.
 *
 * Run `bun run lan` to also open the interface to your phone on the same Wi-Fi.
 */
import { networkInterfaces } from "node:os";

const lan = process.argv.includes("--lan");

const root = new URL("..", import.meta.url).pathname;
const cwd = decodeURIComponent(process.platform === "win32" ? root.replace(/^\//, "") : root);

const server = Bun.spawn(["bun", "run", "--watch", "server/index.ts"], {
  cwd,
  stdout: "inherit",
  stderr: "inherit",
  env: { ...process.env },
});

const viteArgs = ["bun", "x", "vite", "--config", "web/vite.config.ts"];
if (lan) viteArgs.push("--host", "0.0.0.0");

const vite = Bun.spawn(viteArgs, {
  cwd,
  stdout: "inherit",
  stderr: "inherit",
  env: { ...process.env },
});

if (lan) {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === "IPv4" && !item.internal)
    .map((item) => item!.address);
  console.log("AELI is open to this local network:");
  for (const address of addresses) console.log(`  phone: http://${address}:5173`);
  console.log("Use this only on a network you trust. Stop it with Control + C.");
} else {
  console.log("AELI core starting. Interface: http://127.0.0.1:5173");
  console.log("For phone access on the same Wi-Fi, use: bun run lan");
}
console.log("If port 5173 is busy, stop the other process or change web/vite.config.ts.");

const shutdown = () => {
  server.kill();
  vite.kill();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await Promise.all([server.exited, vite.exited]);
