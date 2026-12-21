/** Saved class lists: format and loading, kept free of Svelte state for tests. */

export type ClassList = { id: string; name: string; students: string[] };

type Saved = { version: 1; lists: ClassList[]; activeId: string };

export const CLASSES_KEY = "gurohub.teacher.classes.v1";

const SAMPLE: ClassList = {
  id: "sample",
  name: "Sample class",
  students: ["Ana", "Ben", "Carla", "Dante", "Ella", "Franco", "Gina", "Hector", "Isa", "Jose", "Kim", "Lito"],
};

export function newId(): string {
  return `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function loadSaved(raw: string | null): Saved {
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    const lists = Array.isArray(parsed?.lists)
      ? parsed.lists
          .filter((l): l is ClassList => !!l && typeof l.id === "string" && typeof l.name === "string" && Array.isArray(l.students))
          .map((l) => ({ id: l.id, name: l.name, students: l.students.filter((s) => typeof s === "string") }))
      : [];
    if (lists.length === 0) return { version: 1, lists: [structuredClone(SAMPLE)], activeId: SAMPLE.id };
    const activeId = lists.some((l) => l.id === parsed?.activeId) ? parsed!.activeId! : lists[0].id;
    return { version: 1, lists, activeId };
  } catch {
    return { version: 1, lists: [structuredClone(SAMPLE)], activeId: SAMPLE.id };
  }
}
