/**
 * Turns pasted text into a list of names. Accepts one name per line, or a
 * single line separated by commas or semicolons. Drops numbering such as
 * "1." or "2)", blank lines, and repeated names.
 */
export function parseNames(text: string): string[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const nonEmpty = lines.filter((line) => line.trim());
  const parts = nonEmpty.length === 1 ? nonEmpty[0].split(/[,;\t]/) : nonEmpty.map((line) => line.split("\t")[0]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of parts) {
    const name = raw
      .replace(/^\s*(?:\d{1,3}\s*[.)-]\s+|[-•*]\s+)/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    const key = name.toLocaleLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** "DELA CRUZ, Juan P." → "Juan P. Dela Cruz"; other names are left as they are. */
export function displayName(name: string): string {
  const m = /^([^,]+),\s*(.+)$/.exec(name.trim());
  if (!m) return name.trim();
  const fix = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : s);
  return `${fix(m[2].trim())} ${fix(m[1].trim())}`;
}

/** Sorts names the way a class record does (surname first when written "Surname, Name"). */
export function sortNames(names: readonly string[]): string[] {
  return names.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}
