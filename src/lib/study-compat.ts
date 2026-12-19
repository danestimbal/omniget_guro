// Helpers Study still needs that upstream removed along with it. They live here,
// not in upstream's own modules, so syncing with upstream stays conflict-free.
import { invoke } from "@tauri-apps/api/core";
import { isMac } from "$lib/platform";
import { shellLayout } from "$lib/stores/shell-layout.svelte";

export type RpcSource = "focus" | "music" | "video" | "course" | "reading";

export type RpcSetSourceArgs = {
  source: RpcSource;
  details: string;
  state: string;
  duration?: number;
  position?: number;
  paused?: boolean;
  largeImageKey?: string | null;
};

export async function rpcSetSource(args: RpcSetSourceArgs): Promise<void> {
  try {
    await invoke("rpc_set_source", {
      source: args.source,
      details: args.details,
      state: args.state,
      duration: args.duration ?? 0,
      position: args.position ?? 0,
      paused: args.paused ?? false,
      largeImageKey: args.largeImageKey ?? null,
    });
  } catch {}
}

export async function rpcClearSource(source: RpcSource): Promise<void> {
  try {
    await invoke("rpc_clear_source", { source });
  } catch {}
}

export function isLinux(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  const raw = uaData?.platform || navigator.platform || "";
  return /linux/i.test(raw) && !/android/i.test(raw);
}

export function formatBinding(binding: string): string {
  if (!binding) return "";
  const mac = isMac();
  return binding
    .split("+")
    .map((part) => {
      if (part === "CmdOrCtrl") return (mac ? "⌘" : "Ctrl");
      if (part === "Meta" || part === "Super" || part === "Command") return mac ? "⌘" : "Win";
      if (part === "Alt") return mac ? "⌥" : "Alt";
      if (part === "Shift") return mac ? "⇧" : "Shift";
      if (part === "Control" || part === "Ctrl") return mac ? "⌃" : "Ctrl";
      return part;
    })
    .join(mac ? "" : "+");
}

export function reserveShellBottom(node: HTMLElement) {
  const update = () => { shellLayout.bottomInset = node.getBoundingClientRect().height; };
  const observer = new ResizeObserver(update);
  observer.observe(node);
  update();
  return {
    destroy() {
      observer.disconnect();
      shellLayout.bottomInset = 0;
    },
  };
}
