<script lang="ts">
  import { onDestroy } from "svelte";
  import { open } from "@tauri-apps/plugin-shell";
  import { t } from "$lib/i18n";
  import { auth, authUser } from "$lib/firebase";
  import {
    DASHBOARD_URL,
    DASHBOARD_ORIGIN,
    browserUrl,
    decideSession,
    readFrameMessage,
    sessionKey,
  } from "$lib/teacher-session";

  // Mounted once by the root layout and kept alive while hidden, so an open
  // tool and unsaved work survive a trip to other pages.
  let { visible = false }: { visible?: boolean } = $props();

  const LOAD_TIMEOUT_MS = 20_000;

  let frame = $state<HTMLIFrameElement | null>(null);
  let src = $state(DASHBOARD_URL);
  let loading = $state(true);
  let failed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let urlWaiter: ((href: string | null) => void) | null = null;
  const sentFor = new Set<string>();

  function key(): string | null {
    const apiKey = auth.app.options.apiKey;
    return apiKey ? sessionKey(apiKey) : null;
  }

  function post(message: Record<string, unknown>) {
    frame?.contentWindow?.postMessage(message, DASHBOARD_ORIGIN);
  }

  function waitForDashboard() {
    clearTimeout(timer);
    loading = true;
    failed = false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      loading = false;
      failed = true;
      return;
    }
    // The helper inside the frame answers only on gurohub.com, so no answer
    // means an error page or no connection.
    timer = setTimeout(() => {
      if (loading) {
        loading = false;
        failed = true;
      }
    }, LOAD_TIMEOUT_MS);
  }

  function onFrameLoad() {
    const k = key();
    post({ type: "gurohub-desktop-hello", key: k ?? "" });
  }

  function onMessage(event: MessageEvent) {
    const msg = readFrameMessage(event, frame?.contentWindow);
    if (!msg) return;
    if (msg.type === "gurohub-frame-url") {
      urlWaiter?.(msg.href);
      return;
    }
    clearTimeout(timer);
    loading = false;
    failed = false;
    const k = key();
    if (!k || msg.error) return;
    const user = auth.currentUser;
    const action = decideSession(user?.uid ?? null, msg.uid, sentFor);
    if (action === "send" && user) {
      sentFor.add(user.uid);
      loading = true;
      post({ type: "gurohub-desktop-session", key: k, user: user.toJSON() });
    } else if (action === "signout") {
      post({ type: "gurohub-desktop-signout", key: k });
    }
  }

  function back() {
    post({ type: "gurohub-desktop-back" });
  }

  function reload() {
    if (failed) {
      retry();
      return;
    }
    waitForDashboard();
    post({ type: "gurohub-desktop-reload" });
  }

  function retry() {
    waitForDashboard();
    // A new address forces the frame to load again even after an error page.
    src = `${DASHBOARD_URL}?desktop=${Date.now()}`;
  }

  async function openInBrowser() {
    const href = failed
      ? null
      : await new Promise<string | null>((resolve) => {
          const done = setTimeout(() => resolve(null), 600);
          urlWaiter = (h) => {
            clearTimeout(done);
            resolve(h);
          };
          post({ type: "gurohub-desktop-url" });
        });
    urlWaiter = null;
    await open(browserUrl(href)).catch(() => {});
  }

  // A different app account takes over the dashboard on its next check.
  let lastUid: string | null | undefined;
  $effect(() => {
    const uid = $authUser?.uid ?? null;
    if (lastUid !== undefined && uid !== lastUid && frame) onFrameLoad();
    lastUid = uid;
  });

  waitForDashboard();

  onDestroy(() => clearTimeout(timer));
</script>

<svelte:window onmessage={onMessage} />

<section class="teacher-host" class:hidden={!visible} aria-hidden={!visible} aria-label={$t("teacher.dashboard")}>
  <div class="teacher-bar">
    <button type="button" class="bar-btn" onclick={back} disabled={failed} title={$t("teacher.back")} aria-label={$t("teacher.back")}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
    </button>
    <button type="button" class="bar-btn" onclick={reload} title={$t("teacher.reload")} aria-label={$t("teacher.reload")}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></svg>
    </button>
    <span class="bar-title">
      <img src="/guro_ai.gif" alt="" width="18" height="18" />
      GuroHub
      {#if loading}<span class="spinner small" aria-label={$t("teacher.loading")}></span>{/if}
    </span>
    <a class="bar-link" href="/study/desk">{$t("teacher.desk")}</a>
    <button type="button" class="bar-btn wide" onclick={openInBrowser}>
      {$t("teacher.open_browser")}
    </button>
  </div>

  <div class="teacher-body">
    <iframe
      bind:this={frame}
      {src}
      title={$t("teacher.dashboard")}
      allow="clipboard-read; clipboard-write; fullscreen; camera; microphone"
      referrerpolicy="strict-origin-when-cross-origin"
      onload={onFrameLoad}
      class:faded={failed}
    ></iframe>

    {#if failed}
      <div class="teacher-offline" role="alert">
        <img src="/guro_ai.gif" alt="" width="72" height="72" />
        <h2>{$t("teacher.offline_title")}</h2>
        <p>{$t("teacher.offline_hint")}</p>
        <button type="button" class="retry" onclick={retry}>{$t("teacher.retry")}</button>
      </div>
    {/if}
  </div>
</section>

<style>
  .teacher-host {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    background: var(--pane-bg, var(--bg));
  }
  .teacher-host.hidden {
    display: none;
  }
  .teacher-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--content-border, color-mix(in oklab, var(--secondary) 12%, transparent));
    flex-shrink: 0;
  }
  .bar-btn,
  .bar-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 30px;
    height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--secondary);
    font: inherit;
    font-size: 13px;
    text-decoration: none;
    cursor: pointer;
  }
  .bar-btn:hover:not(:disabled),
  .bar-link:hover {
    background: color-mix(in oklab, var(--accent) 10%, transparent);
  }
  .bar-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .bar-btn:focus-visible,
  .bar-link:focus-visible,
  .retry:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .bar-title {
    flex: 1;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--secondary);
  }
  .bar-title img {
    border-radius: 50%;
  }
  .teacher-body {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  iframe {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: #fff;
  }
  iframe.faded {
    visibility: hidden;
  }
  .teacher-offline {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    text-align: center;
    color: var(--secondary);
    padding: 24px;
  }
  .teacher-offline img {
    border-radius: 50%;
  }
  .teacher-offline h2 {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 600;
  }
  .teacher-offline p {
    margin: 0;
    color: var(--tertiary);
    font-size: 13px;
  }
  .retry {
    margin-top: 6px;
    padding: 8px 18px;
    border: none;
    border-radius: 10px;
    background: var(--accent);
    color: var(--on-accent, #fff);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
