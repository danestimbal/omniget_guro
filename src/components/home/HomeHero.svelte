<script lang="ts">
  import Confetti from "#components/celebrate/Confetti.svelte";
  import LoopMascot from "#components/mascot/LoopMascot.svelte";
  import { authUser } from "$lib/firebase";
  import { t } from "$lib/i18n";
  import type { HomeArt } from "$lib/home/omnibox-controller";

  let {
    art,
    size = 120,
    celebrate = false,
    interactive = false,
    label = "",
    onclick,
  }: {
    art: HomeArt;
    size?: number;
    celebrate?: boolean;
    interactive?: boolean;
    label?: string;
    onclick?: () => void;
  } = $props();

  let firstName = $derived.by(() => {
    const user = $authUser;
    if (!user) return "";
    if (user.displayName) return user.displayName.trim().split(/\s+/)[0];
    if (user.email) {
      const local = user.email.split("@")[0];
      return local.charAt(0).toUpperCase() + local.slice(1);
    }
    return "";
  });

  let greeting = $derived.by(() => {
    if (!firstName || art !== "idle") return "";
    const h = new Date().getHours();
    if (h < 12) return $t("home.greeting_morning", { name: firstName });
    if (h < 18) return $t("home.greeting_afternoon", { name: firstName });
    return $t("home.greeting_evening", { name: firstName });
  });
</script>

<div class="hero-row" class:hero-row--greeting={!!greeting}>
  <div class="home-hero" style:--hero-size="{size}px">
    <LoopMascot
      variant={art}
      {size}
      {celebrate}
      {interactive}
      alt={label}
      {onclick}
    />
    <Confetti active={celebrate} />
  </div>
  {#if greeting}
    <div class="hero-text">
      <h2 class="hero-greeting" title={greeting}>{greeting}</h2>
      <div class="hero-divider" aria-hidden="true"></div>
    </div>
  {/if}
</div>

<style>
  .hero-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3, 12px);
    width: 100%;
    min-width: 0;
  }

  .hero-text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .home-hero {
    position: relative;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: var(--hero-size);
    height: var(--hero-size);
    transition: width var(--duration-base, 200ms) var(--ease-out), height var(--duration-base, 200ms) var(--ease-out);
  }

  .hero-greeting {
    margin: 0;
    white-space: nowrap;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--text-2xl);
    line-height: var(--leading-2xl);
    font-weight: 700;
    color: var(--text);
    text-align: start;
  }

  .hero-divider {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--accent), var(--brand-amber, #D97706));
  }

  @media (prefers-reduced-motion: reduce) {
    .home-hero {
      transition: none;
    }
  }
</style>
