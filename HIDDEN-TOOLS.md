# Tools GuroHub hides or removed

GuroHub is built for teachers, so some parts of OmniGet are not shown. This file
lists each one, why it is hidden, and how to bring it back.

**Hidden** means the code and page are still in the app; only the button or menu
entry is gone. **Removed** means the page was taken out of GuroHub.

## Hidden tools (Tools page)

These 19 tools are left out of the Tools page, the sidebar pins, search, and the
switches in Settings → Tools. Their pages still open if you type the address.

| Tool | What it does | Page | Why it's hidden |
|---|---|---|---|
| League of Legends | Live match helper: enemy cooldowns, gold and scouting | `/league` | A game helper, not for class |
| DevTools | JSON, JWT, hashes, regex and diffs, plus a port inspector | `/devtools` | For programmers |
| Repo to Prompt | Turns a folder or code repository into one file for AI tools | `/pack` | For programmers |
| Scrape | Turns a web page into Markdown, or picks parts of it | `/scrape` | For programmers |
| API | Sends web requests and shows the replies | `/api` | For programmers |
| Components | Browses web design components and adds them to a code project | `/components` | For web designers |
| Motion | Designs animation curves and plays Lottie files | `/motion` | For web designers |
| Palette | Color picker, color scales, contrast checks and design tokens | `/palette` | For web designers |
| Fonts | Browses, compares and installs open fonts | `/fonts` | For web designers |
| Branding | Brand kits with colors, type, logo and voice | `/branding` | For web designers |
| X (Twitter) | Reads and posts on X | `/shortpost` | Social media client |
| Instagram | Reads Instagram and likes, comments or follows | `/photofeed` | Social media client |
| TikTok | Browses TikTok and likes, comments or follows | `/clipfeed` | Social media client |
| Reddit | Browses Reddit and votes, comments or posts | `/forums` | Social media client |
| Pinterest | Browses Pinterest and saves pins | `/pinboard` | Social media client |
| Discord | Reads and replies on Discord, downloads channel media | `/guildchat` | Chat client |
| GitHub | Follows code repositories and releases on GitHub | `/codehub` | For programmers |
| Research | Public social media data through a paid ScrapeCreators key | `/research` | Needs a paid key; for marketers |
| Transfer | Uploads and downloads files on FTP and SFTP servers | `/transfer` | For web hosting and servers |

Downloading videos from these sites still works on the Home page. Only the
built-in clients are hidden.

**To show one again:** remove its id (for example `"league"`) from
`TEACHER_HIDDEN_IDS` in `src/lib/superpowers/catalog.ts`, then rebuild.

## Canvas (hidden by default)

Canvas is a board for AI coding agents (Claude Code, Codex) that work in a
project folder. It is for programmers and needs an AI subscription.

- New installs start with Canvas off. Existing installs turn it off once, the
  first time they open this version.
- **To show it again** (no rebuild needed): Settings → Canvas → **Show the canvas**.
  While it's off, none of Canvas loads or runs.
- The default is `default_world_enabled()` in
  `src-tauri/omniget-core/src/models/settings.rs`. The one-time switch-off is the
  `gurohub.canvasHidden.v1` effect in `src/routes/+layout.svelte`.

Canvas's companion was renamed from Omni to **Guro_Ai**.

## Teacher area: Progress and Achievements (hidden)

The Teacher area (`/study`) opens the GuroHub teacher dashboard, then My Desk.
OmniGet's learner **Progress** (`/study/progress`) and **Achievements**
(`/study/achievements`) pages left the tabs. Their pages and data are kept, and
My Desk still links to Achievements.

**To show them again:** add their entries back to the tab list in
`src/routes/study/+layout.svelte` (see commit `133c74b2`).

## Removed: Community chat and Roadmap

OmniGet's **Chat** and **Roadmap** pages talked to OmniGet's own server
(getomniget.com). Teachers' messages would have gone to OmniGet's public chat, so
they were removed. `/community` and `/community/roadmap` now open About, and
feedback goes to the [GuroHub Facebook page](https://www.facebook.com/gurohub).

The pages were deleted in commit `d8f92a87`. The background commands
(`community_chat_*`, `roadmap_get`) are still in the code but nothing calls them.

**To bring them back:** restore `src/routes/(system)/community/+page.svelte`
and `roadmap/+page.svelte` from the commit before `d8f92a87`, and add their
tabs back in `src/routes/(system)/community/+layout.svelte`. They would still
talk to OmniGet's server.

## Also changed for teachers

- **What's new** shows GuroHub's own release notes (`src/lib/gurohub-changelog.ts`)
  instead of OmniGet's.
- Downloads, music, books, note exports and screen recordings save into
  **GuroHub** folders instead of OmniGet folders.
