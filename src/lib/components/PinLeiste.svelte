<script lang="ts">
  import { t } from "$lib/i18n";
  import { MAX_PINS } from "$lib/szenen";
  import type { Sprache } from "$lib/types";

  interface Props {
    pins: string[];
    sprache: Sprache;
    ausgewaehlt: string | null;
    szenenOffen: boolean;
    titelVon: (id: string) => string | undefined;
    oeffne: (id: string) => void;
    loese: (id: string) => void;
    umschaltenSzenen: () => void;
  }

  let {
    pins,
    sprache,
    ausgewaehlt,
    szenenOffen,
    titelVon,
    oeffne,
    loese,
    umschaltenSzenen,
  }: Props = $props();
</script>

<section class="pins" aria-label={t(sprache, "pins.label")}>
  <span class="label">{t(sprache, "pins.label")}</span>
  {#each pins as id, i (id)}
    <span class="pin" class:aktiv={id === ausgewaehlt}>
      <button class="oeffnen" title="Alt+{i + 1}" onclick={() => oeffne(id)}>
        <kbd>{i + 1}</kbd>
        {titelVon(id) ?? id}
      </button>
      <button
        class="loesen"
        aria-label={t(sprache, "pins.loesen")}
        title={t(sprache, "pins.loesen")}
        onclick={() => loese(id)}
      >
        ×
      </button>
    </span>
  {:else}
    <span class="hinweis">{t(sprache, "pins.leer")}</span>
  {/each}
  {#if pins.length && pins.length < MAX_PINS}
    <span class="frei">{pins.length}/{MAX_PINS}</span>
  {/if}
  <button class="szenen" aria-expanded={szenenOffen} onclick={umschaltenSzenen}>
    {t(sprache, "szenen.knopf")} <kbd>Alt+S</kbd>
  </button>
</section>

<style>
  .pins {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.75rem;
    border-bottom: 1px solid var(--rahmen);
    background: var(--hg-flaeche);
  }
  .label {
    font-size: 0.75rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-leise);
    margin-right: 0.25rem;
  }
  .pin {
    display: inline-flex;
    align-items: stretch;
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    overflow: hidden;
  }
  .pin.aktiv {
    border-color: var(--akzent);
  }
  .pin button {
    font: inherit;
    font-size: 0.9rem;
    color: var(--text);
    background: var(--hg);
    border: none;
    cursor: pointer;
  }
  .oeffnen {
    padding: 0.1rem 0.5rem 0.1rem 0.35rem;
  }
  .loesen {
    padding: 0 0.45rem;
    color: var(--text-leise) !important;
    border-left: 1px solid var(--rahmen) !important;
  }
  .loesen:hover {
    color: var(--k-zustand) !important;
  }
  .hinweis,
  .frei {
    font-size: 0.85rem;
    color: var(--text-leise);
  }
  .szenen {
    margin-left: auto;
    font: inherit;
    font-size: 0.85rem;
    padding: 0.1rem 0.6rem;
    color: var(--text);
    background: var(--hg);
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    cursor: pointer;
  }
  .szenen[aria-expanded="true"] {
    border-color: var(--akzent);
  }
  kbd {
    font-size: 0.75em;
  }
</style>
