// GuroHub's own release notes, shown in About → What's new.
// Newest version first. Uses the small markdown subset of changelog-markdown.ts
// (## and ### headings, "- " lists, **bold**, `code`, [links](https://…)).

export interface GuroHubRelease {
  version: string;
  notes: string;
}

export const GUROHUB_RELEASES: GuroHubRelease[] = [
  {
    version: "1.0.4",
    notes: `## GuroHub 1.0.4 · Teacher edition

### Class games
- **Question Bank**: one place for your questions, with 25 sample questions in Science, Math, English, AP and Filipino. Every game uses them.
- **Quiz Board**, **Category Board**, **Team Race**, **Picture Reveal**, **Bingo Maker** and **Class Points**.
- **Live Quiz** and **Live Poll**: students answer on their phones over the classroom Wi-Fi or your phone hotspot. No internet needed.
- **Flash Card Drill** for math facts, sight words and your own cards, with printable drill sheets.
- **Dice & Coin** for games and taking turns.

### Teacher tools
- **Classroom Kit** (timer, groups, noise meter), **Name Wheel**, **Screen Pen**, **Read Aloud**, **Seat Plan**, **QR Maker**, **Worksheet Maker**, **Reading Check** and **Certificate Maker**.
- The Teacher dashboard brings the gurohub.com tools into the app.

### Look and feel
- The GuroHub blue and amber theme, with Guro_Ai mascot icons.
- Home greets you by name, like the GuroHub website.
- Tools teachers don't need are hidden to keep the app simple.

### Fixes
- Downloads now save into **GuroHub** folders.
- Notices are written in plain words, without internal error codes.
- Claude Code and other npm tools start in the Canvas terminal on Windows.

Based on [OmniGet](https://github.com/tonhowtf/omniget) 1.0.4.`,
  },
];

/** Notes for one version, or "" when GuroHub has none for it. */
export function notesFor(version: string): string {
  return GUROHUB_RELEASES.find((r) => r.version === version)?.notes ?? "";
}

/** Every release, newest first, as one markdown document. */
export function allNotes(): string {
  return GUROHUB_RELEASES.map((r) => r.notes).join("\n\n");
}
