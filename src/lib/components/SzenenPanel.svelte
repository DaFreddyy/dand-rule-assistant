<script lang="ts">
  import { t } from "$lib/i18n";
  import { szenenName, type Szene } from "$lib/szenen";
  import type { Sprache } from "$lib/types";

  interface Props {
    /** eigene zuerst, dann Vorlagen – die ersten neun sind per Taste 1–9 erreichbar */
    szenen: Szene[];
    sprache: Sprache;
    pinsVorhanden: boolean;
    titelVon: (id: string) => string | undefined;
    lade: (szene: Szene) => void;
    speichere: (name: string) => void;
    loesche: (name: string) => void;
    schliesse: () => void;
  }

  let {
    szenen,
    sprache,
    pinsVorhanden,
    titelVon,
    lade,
    speichere,
    loesche,
    schliesse,
  }: Props = $props();
  let neuerName = $state("");

  function absenden(e: SubmitEvent) {
    e.preventDefault();
    if (!neuerName.trim()) return;
    speichere(neuerName);
    neuerName = "";
  }
</script>

<div class="panel" role="dialog" aria-label={t(sprache, "szenen.titel")}>
  <header>
    <h2>{t(sprache, "szenen.titel")}</h2>
    <button
      class="zu"
      aria-label={t(sprache, "hilfe.schliessen")}
      onclick={schliesse}
    >
      Esc
    </button>
  </header>
  <ol>
    {#each szenen as szene, i (szene.name)}
      <li>
        <button class="laden" onclick={() => lade(szene)}>
          {#if i < 9}<kbd>{i + 1}</kbd>{/if}
          <span class="name">{szenenName(szene, sprache)}</span>
          {#if szene.namen}<span class="vorlage">
              {t(sprache, "szenen.vorlage")}
            </span>{/if}
          <span class="inhalt">
            {szene.ids.map((id) => titelVon(id) ?? "?").join(" · ")}
          </span>
        </button>
        {#if !szene.namen}
          <button
            class="loeschen"
            aria-label={`${t(sprache, "szenen.loeschen")}: ${szene.name}`}
            title={t(sprache, "szenen.loeschen")}
            onclick={() => loesche(szene.name)}
          >
            ×
          </button>
        {/if}
      </li>
    {/each}
  </ol>
  <form onsubmit={absenden}>
    <input
      bind:value={neuerName}
      placeholder={t(sprache, "szenen.name_platzhalter")}
      aria-label={t(sprache, "szenen.name_platzhalter")}
      maxlength="40"
      disabled={!pinsVorhanden}
    />
    <button type="submit" disabled={!pinsVorhanden || !neuerName.trim()}>
      {t(sprache, "szenen.speichern")}
    </button>
  </form>
  {#if !pinsVorhanden}<p class="hinweis">
      {t(sprache, "szenen.erst_pinnen")}
    </p>{/if}
</div>

<style>
  .panel {
    position: fixed;
    top: 9rem;
    right: 1rem;
    width: min(30rem, calc(100vw - 2rem));
    max-height: calc(100vh - 11rem);
    overflow-y: auto;
    padding: 0.75rem 1rem;
    background: var(--hg-flaeche);
    border: 2px solid var(--akzent);
    border-radius: 8px;
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.5);
    z-index: 10;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  ol {
    list-style: none;
    margin: 0.5rem 0;
    padding: 0;
  }
  li {
    display: flex;
    gap: 0.25rem;
    margin: 0.25rem 0;
  }
  button,
  input {
    font: inherit;
    color: var(--text);
    background: var(--hg);
    border: 1px solid var(--rahmen);
    border-radius: 6px;
  }
  button {
    cursor: pointer;
  }
  .laden {
    flex: 1;
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 0 0.5rem;
    align-items: baseline;
    text-align: left;
    padding: 0.3rem 0.5rem;
  }
  .laden:hover,
  .laden:focus-visible {
    border-color: var(--akzent);
  }
  .name {
    font-weight: 700;
  }
  .vorlage {
    font-size: 0.7rem;
    color: var(--text-leise);
  }
  .inhalt {
    grid-column: 2 / 4;
    font-size: 0.8rem;
    color: var(--text-leise);
  }
  .loeschen,
  .zu {
    padding: 0 0.6rem;
    color: var(--text-leise);
  }
  form {
    display: flex;
    gap: 0.4rem;
  }
  input {
    flex: 1;
    padding: 0.25rem 0.5rem;
  }
  form button {
    padding: 0.25rem 0.75rem;
  }
  button:disabled,
  input:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .hinweis {
    margin: 0.4rem 0 0;
    font-size: 0.8rem;
    color: var(--text-leise);
  }
  kbd {
    font-size: 0.75em;
  }
</style>
