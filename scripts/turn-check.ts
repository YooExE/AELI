/**
 * End-to-end check of one real chat turn (no auth, no browser).
 * Streams what AELI really answers. Run: bun run scripts/turn-check.ts
 */
import { runTurn } from "../server/ai/chat.ts";

const question = process.argv[2] ?? "In one sentence: what are you?";
let text = "";
const started = Date.now();

for await (const ev of runTurn({ text: question })) {
  if (ev.type === "token") {
    text += ev.text;
    process.stdout.write(ev.text);
  } else if (ev.type === "error") {
    console.log(`\n[error] ${ev.message}`);
  } else if (ev.type === "tool") {
    console.log(`\n[tool] ${ev.name}: ${ev.summary}`);
  }
}

console.log(`\n\n[${Date.now() - started} ms, ${text.trim().length} chars]`);
process.exit(text.trim().length > 0 && !text.includes("could not reach") ? 0 : 1);
