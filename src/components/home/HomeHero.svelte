<script lang="ts">
  import Confetti from "$components/celebrate/Confetti.svelte";
  import type { HomeArt } from "$lib/home/omnibox-controller";
  import { authUser } from "$lib/firebase";
  import { t } from "$lib/i18n";

  let {
    art,
    size = 132,
    celebrate = false,
  }: {
    art: HomeArt;
    size?: number;
    celebrate?: boolean;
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

<!-- GuroHub mascot. Decorative: the state is always said in text next to it. -->
<div class="home-hero" style:--hero-size="{size}px">
  <img class="hero-art" src="/guro_ai.gif" width={size} height={size} alt="" draggable="false" />
  {#if greeting}
    <h2 class="hero-greeting">{greeting}</h2>
    <div class="hero-divider" aria-hidden="true"></div>
  {/if}
  <Confetti active={celebrate} />
</div>

<style>
  .home-hero {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
  }

  .hero-art {
    width: var(--hero-size);
    height: var(--hero-size);
    border-radius: 50%;
    object-fit: cover;
    user-select: none;
    -webkit-user-drag: none;
    filter: drop-shadow(0 10px 18px rgba(var(--shadow-ink), var(--elev-alpha-1)));
    transition: width var(--duration-slow) var(--ease-out), height var(--duration-slow) var(--ease-out);
  }

  .hero-greeting {
    margin: 0;
    font-size: var(--text-2xl);
    line-height: var(--leading-2xl);
    font-weight: 700;
    color: var(--secondary);
    text-align: center;
  }

  .hero-divider {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--success), var(--cta), var(--accent), var(--error));
  }

  @media (prefers-reduced-motion: reduce) {
    .hero-art { transition: none; }
  }
</style>
