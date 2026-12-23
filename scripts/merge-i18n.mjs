/**
 * Merges the locale files after bringing in a new OmniGet release, key by key,
 * so GuroHub's own texts survive without redoing them by hand.
 *
 *   node scripts/merge-i18n.mjs --base v1.0.4 --ours HEAD --theirs v1.0.5
 *
 * base   = the OmniGet release GuroHub was last merged with
 * ours   = GuroHub before the merge (usually HEAD, or HEAD^1 once committed)
 * theirs = the new OmniGet release
 *
 * For every text:
 * - GuroHub changed or added it (ours differs from base): keep GuroHub's text.
 * - GuroHub deleted it (in base, not in ours): leave it out.
 * - Otherwise take OmniGet's new text (new keys, fixes, new translations).
 *
 * Then run `node scripts/apply-rebrand.mjs` to swap names in OmniGet's new texts,
 * and `node scripts/check-i18n.js --strict`. It prints keys both sides changed,
 * so you can look at them.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith("--") ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []),
);
const { base, ours = "HEAD", theirs } = args;
if (!base || !theirs) {
  console.error("usage: node scripts/merge-i18n.mjs --base <old tag> --ours <ref> --theirs <new tag>");
  process.exit(2);
}

const dir = "src/lib/i18n";
const show = (ref, file) => {
  try {
    return JSON.parse(execFileSync("git", ["show", `${ref}:${dir}/${file}`], { encoding: "utf8", maxBuffer: 64 << 20 }));
  } catch {
    return undefined;
  }
};
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const both = [];

function merge(b, o, t, path) {
  if (!isObj(o) || !isObj(t)) {
    if (same(o, b)) return t; // GuroHub left it alone: take OmniGet's
    if (!same(t, b) && !same(t, o) && o !== undefined && t !== undefined) both.push(path);
    return o; // GuroHub's change wins
  }
  const out = {};
  for (const k of Object.keys(t)) {
    const inBase = isObj(b) && k in b;
    const inOurs = k in o;
    if (inBase && !inOurs) continue; // GuroHub removed it
    const v = merge(isObj(b) ? b[k] : undefined, inOurs ? o[k] : undefined, t[k], path ? `${path}.${k}` : k);
    if (v !== undefined) out[k] = v;
  }
  for (const k of Object.keys(o)) {
    if (k in out || k in t) continue;
    const inBase = isObj(b) && k in b;
    if (inBase && same(o[k], b[k])) continue; // OmniGet removed it and GuroHub never touched it
    out[k] = o[k]; // GuroHub's own key
  }
  return out;
}

const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
for (const file of files) {
  const t = show(theirs, file);
  const o = show(ours, file);
  if (!t || !o) {
    console.log(`skip ${file} (missing in ${!t ? theirs : ours})`);
    continue;
  }
  const merged = merge(show(base, file) ?? {}, o, t, "");
  writeFileSync(join(dir, file), JSON.stringify(merged, null, 2) + "\n", "utf8");
}
console.log(`merged ${files.length} locale files`);
if (both.length) {
  console.log(`${both.length} texts changed on both sides (GuroHub's kept); check them:`);
  for (const p of [...new Set(both)].slice(0, 40)) console.log(`  ${p}`);
}
console.log("next: node scripts/apply-rebrand.mjs && node scripts/check-i18n.js --strict");
