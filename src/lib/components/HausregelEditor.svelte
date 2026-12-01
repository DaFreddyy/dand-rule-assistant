<script lang="ts">
  import { onMount } from "svelte";
  import { t } from "$lib/i18n";
  import {
    KATEGORIEN,
    MAX_KURZFASSUNG,
    ausFormular,
    pruefeEintrag,
    zuFormular,
    type Formular,
  } from "$lib/hausregeln";
  import type { Regelwerk } from "$lib/daten";
  import type { Regel, Sprache } from "$lib/types";

  interface Props {
    sprache: Sprache;
    werk: Regelwerk;
    /** bestehende Hausregel (Bearbeiten/Übersetzen) */
    regel?: Regel;
    /** neue Hausregel zu dieser SRD-Regel */
    zuSrd?: string;
    speichere: (f: Formular) => void;
    loesche?: () => void;
    abbrechen: () => void;
  }

  let { sprache, werk, regel, zuSrd, speichere, loesche, abbrechen }: Props =
    $props();

  // Startwerte einmalig übernehmen – der Editor wird pro Bearbeitung neu erzeugt ({#key})
  function startwerte(): Formular {
    const start = zuFormular(regel);
    if (zuSrd) {
      start.ueberschreibt = zuSrd;
      const srd = werk.regeln.get(zuSrd);
      if (srd) start.kategorie = srd.kategorie;
    }
    return start;
  }
  let f = $state<Formular>(startwerte());
  let bezugSuche = $state("");
  let versucht = $state(false);
  let titelFeld: HTMLInputElement;

  const fehler = $derived(
    pruefeEintrag(ausFormular($state.snapshot(f), "custom:rule/vorschau")),
  );
  const punkte = $derived(
    f.kurzfassung.split("\n").filter((z) => z.trim()).length,
  );
  const bezugTitel = $derived(
    f.ueberschreibt ? werk.regeln.get(f.ueberschreibt)?.titel : undefined,
  );
  const vorschlaege = $derived(
    bezugSuche.trim()
      ? werk.suche
          .suche(bezugSuche, { limit: 12 })
          .filter((tr) => !tr.haus)
          .slice(0, 6)
      : [],
  );
  const istUebersetzung = $derived(!!regel?.fallbackSprache);

  onMount(() => titelFeld.focus());

  function absenden(e?: Event) {
    e?.preventDefault();
    versucht = true;
    if (fehler.length) return;
    speichere($state.snapshot(f));
  }

  function tasten(e: KeyboardEvent) {
    const strg = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      abbrechen();
    } else if (strg && (e.key.toLowerCase() === "s" || e.key === "Enter")) {
      e.preventDefault();
      e.stopPropagation();
      absenden();
    }
  }
</script>

<svelte:window onkeydown={tasten} />

<form class="editor" onsubmit={absenden} aria-label={t(sprache, "haus.editor")}>
  <header>
    <h1>
      {regel && !istUebersetzung
        ? t(sprache, "haus.bearbeiten")
        : t(sprache, "haus.neu")}
      <span class="sprache">{sprache.toUpperCase()}</span>
    </h1>
    {#if istUebersetzung}<p class="hinweis">
        {t(sprache, "haus.uebersetzung")}
      </p>{/if}
  </header>

  <label>
    {t(sprache, "haus.titel")}
    <input bind:this={titelFeld} bind:value={f.titel} maxlength="80" required />
  </label>

  <label>
    {t(sprache, "haus.kategorie")}
    <select bind:value={f.kategorie}>
      {#each KATEGORIEN as k (k)}
        <option value={k}>{t(sprache, `kategorie.${k}`)}</option>
      {/each}
    </select>
  </label>

  <label>
    {t(sprache, "haus.kurzfassung")}
    <span class="zaehler" class:zuviel={punkte > MAX_KURZFASSUNG}>
      {punkte}/{MAX_KURZFASSUNG}
    </span>
    <textarea
      bind:value={f.kurzfassung}
      rows="5"
      placeholder={t(sprache, "haus.kurzfassung_hilfe")}></textarea>
  </label>

  <fieldset>
    <legend>{t(sprache, "haus.bezug")}</legend>
    {#if f.ueberschreibt}
      <div class="bezug">
        <strong>{bezugTitel ?? f.ueberschreibt}</strong>
        <button type="button" onclick={() => (f.ueberschreibt = "")}>
          {t(sprache, "haus.bezug_entfernen")}
        </button>
      </div>
      <div class="modus">
        <label class="radio">
          <input
            type="radio"
            bind:group={f.ueberschreibModus}
            value="ergaenzt"
          />
          {t(sprache, "haus.ergaenzt")}
        </label>
        <label class="radio">
          <input
            type="radio"
            bind:group={f.ueberschreibModus}
            value="ersetzt"
          />
          {t(sprache, "haus.ersetzt")}
        </label>
      </div>
    {:else}
      <input
        bind:value={bezugSuche}
        placeholder={t(sprache, "haus.bezug_suche")}
      />
      {#if vorschlaege.length}
        <ul class="vorschlaege">
          {#each vorschlaege as v (v.id)}
            <li>
              <button
                type="button"
                onclick={() => {
                  f.ueberschreibt = v.id;
                  bezugSuche = "";
                }}
              >
                {v.titel}
                <span class="kat-{v.kategorie}">
                  {t(sprache, `kategorie.${v.kategorie}`)}
                </span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </fieldset>

  <label>
    {t(sprache, "haus.beispiele")}
    <textarea bind:value={f.beispiele} rows="2"></textarea>
  </label>

  <label>
    {t(sprache, "haus.details")}
    <textarea bind:value={f.details} rows="6" class="mono"></textarea>
  </label>

  <div class="zweispaltig">
    <label>
      {t(sprache, "haus.aliase")}
      <input bind:value={f.aliase} placeholder="z. B. Patzer, Fumble" />
    </label>
    <label>
      {t(sprache, "haus.tags")}
      <input bind:value={f.tags} placeholder="kampf, wuerfel" />
    </label>
  </div>

  {#if versucht && fehler.length}
    <ul class="fehler" role="alert">
      {#each fehler as m (m)}<li>{m}</li>{/each}
    </ul>
  {/if}

  <footer>
    <button type="submit" class="primaer">
      {t(sprache, "haus.speichern")} <kbd>Strg+S</kbd>
    </button>
    <button type="button" onclick={abbrechen}>
      {t(sprache, "haus.abbrechen")} <kbd>Esc</kbd>
    </button>
    {#if loesche && regel && !istUebersetzung}
      <button type="button" class="loeschen" onclick={loesche}>
        {t(sprache, "haus.loeschen")}
      </button>
    {/if}
  </footer>
</form>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    max-width: 46rem;
  }
  h1 {
    margin: 0;
    font-size: 1.4rem;
  }
  .sprache {
    font-size: 0.8rem;
    color: var(--akzent);
  }
  .hinweis {
    margin: 0.25rem 0 0;
    color: var(--text-leise);
  }
  label,
  legend {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.85rem;
    color: var(--text-leise);
  }
  label {
    position: relative;
  }
  input,
  select,
  textarea {
    font: inherit;
    font-size: 1rem;
    color: var(--text);
    background: var(--hg-flaeche);
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    padding: 0.35rem 0.5rem;
  }
  input:focus,
  select:focus,
  textarea:focus {
    outline: none;
    border-color: var(--akzent);
  }
  textarea {
    resize: vertical;
  }
  .mono {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 0.9rem;
  }
  .zaehler {
    position: absolute;
    right: 0;
    top: 0;
  }
  .zuviel {
    color: var(--k-zustand);
    font-weight: 700;
  }
  fieldset {
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    padding: 0.5rem 0.75rem;
  }
  .bezug,
  .modus {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .radio {
    flex-direction: row;
    align-items: center;
    gap: 0.35rem;
    color: var(--text);
    font-size: 0.95rem;
  }
  .vorschlaege {
    list-style: none;
    padding: 0;
    margin: 0.3rem 0 0;
  }
  .vorschlaege button {
    width: 100%;
    display: flex;
    justify-content: space-between;
    text-align: left;
  }
  .zweispaltig {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
  }
  button {
    font: inherit;
    color: var(--text);
    background: var(--hg-flaeche);
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    padding: 0.25rem 0.75rem;
    cursor: pointer;
  }
  .primaer {
    color: var(--hg);
    background: var(--akzent);
    border-color: var(--akzent);
    font-weight: 700;
  }
  .loeschen {
    margin-left: auto;
    color: var(--k-zustand);
  }
  footer {
    display: flex;
    gap: 0.5rem;
  }
  .fehler {
    margin: 0;
    padding: 0.5rem 0.5rem 0.5rem 1.5rem;
    color: var(--k-zustand);
    border: 1px solid var(--k-zustand);
    border-radius: 6px;
  }
  kbd {
    font-size: 0.75em;
  }
</style>
