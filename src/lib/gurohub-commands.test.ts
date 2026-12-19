import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// A command missing from the backend fails only at runtime. Upstream once stopped
// exposing open_auth_webview, which would have broken Google and Apple sign-in.
const KNOWN_ABSENT = new Set([
  "rpc_set_source", // Discord status from Study: best-effort, upstream dropped it
  "rpc_clear_source",
  "telegram_bot_upload_file", // never existed in this app's backend
  "telegram_user_upload_file",
]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

it("every backend command the login screen and Study call is registered", () => {
  const handlers = readFileSync("src-tauri/src/handlers.rs", "utf8");
  const sources = [
    ...files("src/routes/study"),
    ...files("src/components/auth"),
    ...files("src/lib").filter((path) => /[\\/]study/.test(path)),
  ].filter((path) => /\.(svelte|ts)$/.test(path));
  const missing = new Set<string>();
  for (const path of sources) {
    const text = readFileSync(path, "utf8");
    for (const [, name] of text.matchAll(/(?<![A-Za-z])invoke(?:<[^()]*?>)?\(\s*"([a-z0-9_]+)"/g)) {
      if (!KNOWN_ABSENT.has(name) && !new RegExp(`::${name},`).test(handlers)) missing.add(name);
    }
  }
  expect([...missing]).toEqual([]);
});
