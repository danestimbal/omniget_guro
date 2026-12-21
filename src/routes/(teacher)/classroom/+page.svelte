<script lang="ts">
  import ToolPage from "#components/teacher-tools/ToolPage.svelte";
  import ClassPicker from "#components/teacher-tools/ClassPicker.svelte";
  import ClassTimer from "#components/teacher-tools/classroom/ClassTimer.svelte";
  import NamePicker from "#components/teacher-tools/classroom/NamePicker.svelte";
  import GroupMaker from "#components/teacher-tools/classroom/GroupMaker.svelte";
  import NoiseMeter from "#components/teacher-tools/classroom/NoiseMeter.svelte";

  type Tab = "timer" | "picker" | "groups" | "noise";
  const TABS: { id: Tab; label: string }[] = [
    { id: "timer", label: "Timer" },
    { id: "picker", label: "Pick a name" },
    { id: "groups", label: "Groups" },
    { id: "noise", label: "Noise meter" },
  ];

  let tab = $state<Tab>("timer");
  let needsClass = $derived(tab === "picker" || tab === "groups");
</script>

<ToolPage title="Classroom Kit" subtitle="A timer, a name picker, a group maker and a noise meter for the projector. Works without internet.">
  {#snippet actions()}
    {#if needsClass}<ClassPicker compact />{/if}
  {/snippet}

  <div class="segmented tabs" role="tablist" aria-label="Classroom tools">
    {#each TABS as t (t.id)}
      <button type="button" class="segmented-btn" role="tab" aria-selected={tab === t.id} onclick={() => (tab = t.id)}>{t.label}</button>
    {/each}
  </div>

  <section class="surface-card tool-card">
    {#if tab === "timer"}
      <ClassTimer />
    {:else if tab === "picker"}
      <NamePicker />
    {:else if tab === "groups"}
      <GroupMaker />
    {:else}
      <NoiseMeter />
    {/if}
  </section>
</ToolPage>

<style>
  .tabs {
    align-self: flex-start;
  }
</style>
