import { STUDY_ANKI_ENABLED, STUDY_FOCUS_ENABLED, STUDY_NOTES_ENABLED } from "$lib/study-feature-flags";

export interface DeskSection {
  href: string;
  labelKey: string;
  /** SVG path data for a 24x24 outline icon. */
  icon: string;
}

// The teacher's own tools on My Desk (/study/desk). The GuroHub dashboard is
// /study; Progress and Achievements keep their pages but are not listed.
const ALL_SECTIONS: DeskSection[] = [
  { href: "/study/library", labelKey: "study.hub.library", icon: "M4 6h16M4 12h16M4 18h16" },
  { href: "/study/anki", labelKey: "study.hub.anki", icon: "M4 5h16v14H4z M4 9h16" },
  { href: "/study/focus", labelKey: "study.hub.focus", icon: "M12 6v6l4 2 M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z" },
  { href: "/study/notes", labelKey: "study.hub.notes", icon: "M4 4h12l4 4v12H4z M14 4v5h5" },
  { href: "/study/read", labelKey: "study.hub.read", icon: "M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z" },
  { href: "/study/music", labelKey: "study.hub.music", icon: "M9 18V5l12-2v13 M6 18 a3 3 0 1 0 0 0.01z M18 16 a3 3 0 1 0 0 0.01z" },
  { href: "/study/settings", labelKey: "study.hub.settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z" },
];

export const DESK_SECTIONS: DeskSection[] = ALL_SECTIONS.filter((s) => {
  if (s.href === "/study/notes") return STUDY_NOTES_ENABLED;
  if (s.href === "/study/anki") return STUDY_ANKI_ENABLED;
  if (s.href === "/study/focus") return STUDY_FOCUS_ENABLED;
  return true;
});
