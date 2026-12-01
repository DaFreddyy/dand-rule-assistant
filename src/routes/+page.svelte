<script lang="ts">
  import { onMount } from "svelte";
  import { t, type Sprache } from "$lib/i18n";

  const SPEICHER_SCHLUESSEL = "regel-assistent.sprache";

  let sprache = $state<Sprache>("de");
  let suche = $state("");
  let version = $state("dev");
  let suchfeld: HTMLInputElement;

  onMount(async () => {
    try {
      const gespeichert = localStorage.getItem(SPEICHER_SCHLUESSEL);
      if (gespeichert === "de" || gespeichert === "en") sprache = gespeichert;
    } catch {
      /* localStorage nicht verfügbar – Standard bleibt DE */
    }
    document.documentElement.lang = sprache;
    suchfeld.focus();
    if ("__TAURI_INTERNALS__" in window) {
      const { getVersion } = await import("@tauri-apps/api/app");
      version = await getVersion();
    }
  });

  function setzeSprache(neu: Sprache) {
    sprache = neu;
    document.documentElement.lang = neu;
    try {
      localStorage.setItem(SPEICHER_SCHLUESSEL, neu);
    } catch {
      /* ignorieren */
    }
  }

  function tasten(e: KeyboardEvent) {
    if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      setzeSprache(sprache === "de" ? "en" : "de");
    } else if (
      (e.ctrlKey && e.key.toLowerCase() === "k") ||
      (e.key === "/" && document.activeElement !== suchfeld)
    ) {
      e.preventDefault();
      suchfeld.focus();
      suchfeld.select();
    } else if (e.key === "Escape") {
      suche = "";
      suchfeld.focus();
    } else if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      document.activeElement !== suchfeld
    ) {
      // Globaler Fokus-Fang: jedes Zeichen landet in der Suche
      suchfeld.focus();
    }
  }
</script>

<svelte:window onkeydown={tasten} />

<main>
  <header>
    <input
      bind:this={suchfeld}
      bind:value={suche}
      type="search"
      class="suche"
      placeholder={t(sprache, "suche.platzhalter")}
      aria-label={t(sprache, "suche.label")}
      autocomplete="off"
      spellcheck="false"
    />
    <div class="sprache" role="group" aria-label={t(sprache, "sprache.label")}>
      <button
        aria-pressed={sprache === "de"}
        onclick={() => setzeSprache("de")}
      >
        DE
      </button>
      <button
        aria-pressed={sprache === "en"}
        onclick={() => setzeSprache("en")}
      >
        EN
      </button>
    </div>
  </header>

  <section class="leer">
    {#if suche}
      <p>{t(sprache, "phase0.suche_folgt")}</p>
    {:else}
      <p>{t(sprache, "phase0.hinweis")}</p>
      <p class="tasten">
        <kbd>Strg</kbd>+<kbd>K</kbd>
        {t(sprache, "taste.suche")} · <kbd>Strg</kbd>+<kbd>L</kbd>
        {t(sprache, "taste.sprache")} · <kbd>Esc</kbd>
        {t(sprache, "taste.leeren")}
      </p>
    {/if}
  </section>

  <footer>
    <span>v{version}</span>
    <span>{t(sprache, "lizenz")}</span>
  </footer>
</main>

<style>
  :global(:root) {
    --hg: #121212;
    --hg-flaeche: #1e1e1e;
    --text: #e8e6e3;
    --text-leise: #a8a6a3;
    --akzent: #f0b429;
    --rahmen: #3a3a3a;
    font-family: "Atkinson Hyperlegible", "Segoe UI", system-ui, sans-serif;
    font-size: 17px;
    line-height: 1.5;
    color: var(--text);
    background: var(--hg);
  }
  @media (prefers-color-scheme: light) {
    :global(:root) {
      --hg: #fafaf8;
      --hg-flaeche: #ffffff;
      --text: #1a1a1a;
      --text-leise: #555;
      --akzent: #8a5a00;
      --rahmen: #c8c8c8;
    }
  }
  :global(body) {
    margin: 0;
  }
  main {
    display: grid;
    grid-template-rows: auto 1fr auto;
    min-height: 100vh;
  }
  header {
    display: flex;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--rahmen);
  }
  .suche {
    flex: 1;
    font: inherit;
    font-size: 1.25rem;
    padding: 0.5rem 0.75rem;
    color: var(--text);
    background: var(--hg-flaeche);
    border: 2px solid var(--rahmen);
    border-radius: 6px;
  }
  .suche:focus {
    outline: none;
    border-color: var(--akzent);
  }
  .sprache {
    display: flex;
  }
  .sprache button {
    font: inherit;
    font-weight: 700;
    padding: 0 0.75rem;
    color: var(--text-leise);
    background: var(--hg-flaeche);
    border: 2px solid var(--rahmen);
    cursor: pointer;
  }
  .sprache button:first-child {
    border-radius: 6px 0 0 6px;
  }
  .sprache button:last-child {
    border-radius: 0 6px 6px 0;
    border-left: none;
  }
  .sprache button[aria-pressed="true"] {
    color: var(--hg);
    background: var(--akzent);
    border-color: var(--akzent);
  }
  .leer {
    padding: 2rem 1rem;
    color: var(--text-leise);
    text-align: center;
  }
  kbd {
    padding: 0 0.3em;
    border: 1px solid var(--rahmen);
    border-radius: 4px;
    font-family: inherit;
  }
  footer {
    display: flex;
    justify-content: space-between;
    padding: 0.4rem 1rem;
    font-size: 0.8rem;
    color: var(--text-leise);
    border-top: 1px solid var(--rahmen);
  }
</style>
