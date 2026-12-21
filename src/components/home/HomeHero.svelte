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
  <h2 class="hero-greeting">{greeting}</h2>
  <div class="hero-divider" aria-hidden="true"></div>
{/if}

<style>
  .home-hero {
    position: relative;
    display: grid;
    place-items: center;
    width: var(--hero-size);
    height: var(--hero-size);
    transition: width var(--duration-base, 200ms) var(--ease-out), height var(--duration-base, 200ms) var(--ease-out);
  }

  .hero-greeting {
    margin: var(--space-3) 0;
    white-space: nowrap;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--text-2xl);
    line-height: var(--leading-2xl);
    font-weight: 700;
    color: var(--text);
    text-align: center;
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
