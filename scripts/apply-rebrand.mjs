/**
 * Re-applies the mechanical half of the GuroHub rebrand: the OmniGet -> GuroHub
 * string swap and the extra keys in the i18n locale files.
 *
 * GuroHub merges OmniGet release tags (no rebase). When the locale files
 * conflict, run scripts/merge-i18n.mjs first, then this script. See REBRAND.md.
 *
 * Idempotent: running it on an already-branded tree changes nothing.
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The credit to the original project must keep its real name (GPL-3.0 attribution).
const CREDIT = /OmniGet(?= by tonho)/g;
const KEEP = "\u0000UPSTREAM\u0000";

const swap = (s) =>
  s
    .replace(CREDIT, KEEP)
    .replaceAll("OmniGet", "GuroHub")
    .replaceAll("Omniget", "GuroHub")
    // Leave real identifiers alone: URLs, package names, the deep-link scheme, CLI commands.
    .replace(/(?<![\/.@`-])omniget(?![-\/:.]\S| claude)/g, "gurohub")
    .replaceAll("OMNIGET", "GUROHUB")
    .replaceAll(KEEP, "OmniGet");

// The Canvas companion is called Guro_Ai in GuroHub (upstream: Omni).
const omni = (s) => (typeof s === "string" ? s.replace(/\bOmni\b/g, "Guro_Ai") : s);
function renameCompanion(j) {
  if (j.canvas?.engine) j.canvas.engine.companion = omni(j.canvas.engine.companion);
  for (const k of Object.keys(j.canvas?.companion ?? {})) j.canvas.companion[k] = omni(j.canvas.companion[k]);
  if (j.agents?.prompts) j.agents.prompts.omni = omni(j.agents.prompts.omni);
}

// The mascot is Guro_Ai (upstream: Loop). Only the mascot texts: the Loop browser
// extension and the video player's A-B loop keep their names.
const loop = (s) => (typeof s === "string" ? s.replace(/\bLoop\b/g, "Guro_Ai") : s);
function renameMascot(j) {
  for (const k of Object.keys(j.pet ?? {})) {
    const v = j.pet[k];
    if (typeof v === "string") j.pet[k] = loop(v);
    else if (v && typeof v === "object") for (const kk of Object.keys(v)) v[kk] = loop(v[kk]);
  }
  const pet = j.settings?.integrations?.pet;
  for (const k of Object.keys(pet ?? {})) pet[k] = loop(pet[k]);
  if (j.onboarding) j.onboarding.done_desc = loop(j.onboarding.done_desc);
  if (j.usage_tray?.menu) j.usage_tray.menu.colored = loop(j.usage_tray.menu.colored);
}

function walk(node) {
  if (typeof node === "string") return swap(node);
  if (Array.isArray(node)) return node.map(walk);
  if (node && typeof node === "object")
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
  return node;
}

const i18nDir = "src/lib/i18n";
for (const f of readdirSync(i18nDir).filter((n) => n.endsWith(".json"))) {
  const p = join(i18nDir, f);
  const raw = readFileSync(p, "utf8");
  const crlf = raw.includes("\r\n");
  const j = walk(JSON.parse(raw));
  renameCompanion(j);
  renameMascot(j);

  j.home ??= {};
  if (!j.home.greeting_morning) {
    j.home = {
      greeting_morning: "Good morning, {{name}}",
      greeting_afternoon: "Good afternoon, {{name}}",
      greeting_evening: "Good evening, {{name}}",
      ...j.home,
    };
  }
  j.auth = { log_out: "Log Out", loading: "Loading GuroHub...", ...(j.auth ?? {}) };

  let out = JSON.stringify(j, null, 2) + "\n";
  if (crlf) out = out.replaceAll("\n", "\r\n");
  writeFileSync(p, out, "utf8");
}

console.log(`branded ${i18nDir}/*.json — now run: pnpm generate:i18n-keys`);
