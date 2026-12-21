/**
 * Class lists shared by the teacher tools (Classroom Kit, Name Wheel,
 * Certificates, Seat Plan). Kept on this computer only.
 */

import { CLASSES_KEY, loadSaved, newId, type ClassList } from "./classes";

export type { ClassList };

type Saved = { version: 1; lists: ClassList[]; activeId: string };

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

class Classes {
  lists = $state<ClassList[]>([]);
  activeId = $state("");

  constructor() {
    const saved = loadSaved(storage()?.getItem(CLASSES_KEY) ?? null);
    this.lists = saved.lists;
    this.activeId = saved.activeId;
  }

  get active(): ClassList {
    return this.lists.find((l) => l.id === this.activeId) ?? this.lists[0];
  }

  private save() {
    const data: Saved = { version: 1, lists: $state.snapshot(this.lists), activeId: this.activeId };
    storage()?.setItem(CLASSES_KEY, JSON.stringify(data));
  }

  select(id: string) {
    if (this.lists.some((l) => l.id === id)) {
      this.activeId = id;
      this.save();
    }
  }

  add(name: string, students: string[] = []): string {
    const id = newId();
    this.lists.push({ id, name: name.trim() || "New class", students });
    this.activeId = id;
    this.save();
    return id;
  }

  update(id: string, patch: Partial<Omit<ClassList, "id">>) {
    const list = this.lists.find((l) => l.id === id);
    if (!list) return;
    if (patch.name !== undefined) list.name = patch.name.trim() || list.name;
    if (patch.students !== undefined) list.students = patch.students;
    this.save();
  }

  remove(id: string) {
    if (this.lists.length <= 1) return;
    this.lists = this.lists.filter((l) => l.id !== id);
    if (this.activeId === id) this.activeId = this.lists[0].id;
    this.save();
  }
}

export const classes = new Classes();
