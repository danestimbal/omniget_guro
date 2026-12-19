# GuroHub: how the fork is structured and how to sync upstream

This repo is a fork of [tonhowtf/omniget](https://github.com/tonhowtf/omniget).
It is upstream's code plus three things:

1. the **GuroHub branding** and the Firebase login gate,
2. the **Study** area, which upstream removed on 2026-09-26 (commit `20eb4ab5`),
3. the small **plugin loader** Study needs, because its backend is a native plugin.

Internal names (`omniget-*` crates, the `omniget://` scheme, the `omniget`
command, the `wtf.tonho.omniget` data folder) stay as upstream has them.

## Syncing with upstream

Merge release tags. Do not rebase: upstream's history deletes Study.

```bash
git fetch upstream --tags
git switch -c update/vX.Y.Z
git merge vX.Y.Z
node scripts/apply-rebrand.mjs     # after taking upstream's side of src/lib/i18n/*.json
pnpm install
```

If the locale files conflict, take upstream's side, then restore the `study`
block, the `auth` block and `home.greeting_*` from the previous version.

### Files that carry GuroHub edits

| File | What to keep |
|------|--------------|
| `src-tauri/tauri.conf.json` | product name, identifier `com.gurohub.videodownloader`, window title, publisher, updater endpoint, `createUpdaterArtifacts: false`. Keep `schemes: ["omniget"]`. |
| `package.json` | name, `firebase`, Study's editor and diagram packages |
| `src/app.html`, `src/app.css` | title; `--accent` and `--cta*` colours in the dark and light themes |
| `src/routes/+layout.svelte` | login gate (`$isAuthLoading`, `LoginScreen`) |
| `src/components/mascot/LoopMascot.svelte` | always `/guro_ai.gif`, circular |
| `src/components/home/HomeHero.svelte` | greeting and divider |
| `src/components/shell/AppSidebar.svelte` | name, Log Out button |
| `src/components/shell/{AppToolbar,SidebarGlyph}.svelte`, `src/lib/nav-config.ts` | Study title, icon and menu entry |
| `src/routes/(system)/community/about/+page.svelte` | name, logo, Facebook link |
| `scripts/check-i18n.js` | Study and the login screen may hold plain English |
| `src-tauri/src/{lib,handlers}.rs`, `src-tauri/src/commands/mod.rs`, `src-tauri/Cargo.toml` | Study loader and GuroHub commands |

Files that exist only here: `src/routes/study`, `src/lib/study*`, `src/lib/reader*`,
`src/lib/{firebase,plugin-invoke,notes-bridge,anki-bridge,reading-session}.ts`,
`src-tauri/omniget-plugin-sdk`, `src-tauri/src/plugin_{host,loader}.rs`,
`src-tauri/src/commands/{plugins,gurohub,clip}.rs`.

## The Study plugin is irreplaceable

Study's backend is `omniget_plugin_study.dll`. Upstream took its download source
down, so keep the backup. The app never downloads plugins; it loads only copies
already in `%APPDATA%\wtf.tonho.omniget\plugins`.

The plugin only loads in an app built with **exactly Rust 1.97.0**
(`rust-toolchain.toml`). If upstream moves to another version, keep 1.97.0 or
Study stops working. After any dependency update, test against a disposable copy
of the plugin folder:

```bash
GUROHUB_PLUGIN_TEST_DIR=D:/path/to/copy cargo test -p omniget --lib plugin -- --include-ignored
```

## Build

`.env.local` (not in git) must hold the Firebase settings. C: is short on space:

```bash
export CARGO_HOME=D:/gurohub-cargo-home CARGO_TARGET_DIR=D:/gurohub-target/v104
pnpm check && pnpm test
pnpm exec tauri build --bundles nsis
```
