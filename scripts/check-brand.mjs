/**
 * Lists "OmniGet" / "Omni" texts in the code (Rust, Svelte, TypeScript) that are
 * new since the last accepted check, so an OmniGet update can't quietly bring the
 * old name back onto teachers' screens. The locale files are handled by
 * apply-rebrand.mjs instead.
 *
 *   node scripts/check-brand.mjs            # list new mentions, exit 1 if any
 *   node scripts/check-brand.mjs --accept   # accept the current ones (after review)
 *
 * Accepted mentions are kept, by file and line text, in scripts/brand-baseline.json.
 * Many are fine to keep: internal ids, user agents, tests, comments, the credit.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOTS = ["src", "src-tauri/src", "src-tauri/crates", "src-tauri/omniget-core/src", "src-tauri/omniget-cli/src"];
const SKIP_DIRS = new Set(["node_modules", "target", "i18n", "dev", ".svelte-kit"]);
const EXT = /\.(rs|svelte|ts)$/;
const NAME = /OmniGet|\bOmni\b/;
const COMMENT = /^\s*(\/\/|\*|\/\*|#\[doc)/;
const BASELINE = "scripts/brand-baseline.json";

function* files(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* files(join(dir, e.name));
    } else if (EXT.test(e.name) && !/\.test\.ts$/.test(e.name)) {
      yield join(dir, e.name);
    }
  }
}

const found = new Map();
for (const root of ROOTS) {
  for (const f of files(root)) {
    const rel = relative(".", f).replaceAll("\\", "/");
    for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
      if (NAME.test(line) && !COMMENT.test(line)) {
        const key = `${rel} :: ${line.trim()}`;
        found.set(key, (found.get(key) ?? 0) + 1);
      }
    }
  }
}

if (process.argv.includes("--accept")) {
  const sorted = Object.fromEntries([...found.entries()].sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`accepted ${found.size} lines in ${BASELINE}`);
  process.exit(0);
}

const accepted = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
const fresh = [...found.entries()].filter(([k, n]) => n > (accepted[k] ?? 0)).map(([k]) => k);
if (!fresh.length) {
  console.log(`brand check: no new OmniGet/Omni texts (${found.size} accepted lines)`);
  process.exit(0);
}
console.log(`brand check: ${fresh.length} new lines mention OmniGet or Omni.`);
console.log("Change the ones teachers can see to GuroHub / Guro_Ai, then run with --accept.\n");
for (const k of fresh) console.log(`  ${k.length > 220 ? k.slice(0, 217) + "…" : k}`);
process.exit(1);
