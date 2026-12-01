<script lang="ts">
  import { marked } from "marked";
  import DOMPurify from "dompurify";
  import { t } from "$lib/i18n";
  import type { Regel, Sprache } from "$lib/types";

  interface Props {
    regel: Regel;
    sprache: Sprache;
    /** Dieselbe Regel in der anderen Sprache (für Alt+L) */
    andere?: Regel;
    zeigeAndere: boolean;
    volltextOffen: boolean;
    titelVon: (id: string) => string | undefined;
    oeffne: (id: string) => void;
    umschaltenVolltext: () => void;
    angeheftet: boolean;
    umschaltenPin: () => void;
    /** Hausregeln, die diese (SRD-)Regel ergänzen/ersetzen */
    hausregeln: Regel[];
    /** bei Hausregeln: die SRD-Regel, auf die sie sich bezieht */
    bezug?: Regel;
    bearbeiten: () => void;
  }

  let {
    regel,
    sprache,
    andere,
    zeigeAndere,
    volltextOffen,
    titelVon,
    oeffne,
    umschaltenVolltext,
    angeheftet,
    umschaltenPin,
    hausregeln,
    bezug,
    bearbeiten,
  }: Props = $props();
  let originalOffen = $state(false);
  const istHaus = $derived(regel.quelle.typ === "custom");

  const html = $derived(
    regel.details
      ? DOMPurify.sanitize(
          marked.parse(regel.details, { async: false }) as string,
        )
      : "",
  );
  const kategorieText = $derived.by(() => {
    const basis = t(sprache, `kategorie.${regel.kategorie}`);
    return regel.unterkategorie && regel.unterkategorie !== basis
      ? `${basis} · ${regel.unterkategorie}`
      : basis;
  });
  const quelleText = $derived(
    [
      regel.quelle.werk ?? regel.quelle.autor,
      regel.quelle.abschnitt,
      regel.quelle.lizenz,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const verweise = $derived(
    (regel.verweise ?? [])
      .map((id) => ({ id, titel: titelVon(id) }))
      .filter((v) => v.titel),
  );
</script>

<article class="karte" aria-labelledby="karte-titel">
  <header>
    <h1 id="karte-titel">{regel.titel}</h1>
    <span class="kategorie kat-{regel.kategorie}">{kategorieText}</span>
    {#if regel.daten?.konzentration === true}<span class="badge zauber">
        {t(sprache, "zauber.konzentration")}
      </span>{/if}
    {#if regel.daten?.einstimmung === true}<span class="badge zauber">
        {t(sprache, "magie.einstimmung")}
      </span>{/if}
    {#if regel.daten?.ritual === true}<span class="badge zauber">
        {t(sprache, "zauber.ritual")}
      </span>{/if}
    <button class="aktion" title="Strg+E" onclick={bearbeiten}>
      {istHaus
        ? t(
            sprache,
            regel.fallbackSprache ? "karte.uebersetzen" : "karte.bearbeiten",
          )
        : t(sprache, "karte.hausregel_dazu")}
      <kbd>Strg+E</kbd>
    </button>
    <button
      class="pin"
      aria-pressed={angeheftet}
      title={`${t(sprache, angeheftet ? "pins.loesen" : "pins.anheften")} (Strg+P)`}
      onclick={umschaltenPin}
    >
      {angeheftet ? t(sprache, "pins.angeheftet") : t(sprache, "pins.anheften")}
      <kbd>Strg+P</kbd>
    </button>
    {#if istHaus}<span class="badge">{t(sprache, "karte.hausregel")}</span>{/if}
    {#if regel.fallbackSprache}<span class="badge leise">
        {t(sprache, "karte.nur").replace(
          "{sprache}",
          regel.fallbackSprache.toUpperCase(),
        )}
      </span>{/if}
  </header>

  {#each hausregeln as h (h.id)}
    <button
      class="banner"
      class:ersetzt={h.ueberschreibModus === "ersetzt"}
      onclick={() => oeffne(h.id)}
    >
      ⚑ {t(
        sprache,
        h.ueberschreibModus === "ersetzt"
          ? "karte.ersetzt_durch"
          : "karte.ergaenzt_durch",
      )}
      <strong>{h.titel}</strong>
    </button>
  {/each}
  {#if bezug}
    <div class="bezug">
      {t(
        sprache,
        regel.ueberschreibModus === "ersetzt"
          ? "karte.ersetzt"
          : "karte.ergaenzt",
      )}
      <button class="verweis" onclick={() => oeffne(bezug.id)}>
        {bezug.titel}
      </button>
      <button
        class="klein"
        aria-expanded={originalOffen}
        onclick={() => (originalOffen = !originalOffen)}
      >
        {originalOffen ? "▾" : "▸"}
        {t(sprache, "karte.original")}
      </button>
      {#if originalOffen}
        <ul>
          {#each bezug.kurzfassung as p, i (i)}<li>{p}</li>{/each}
        </ul>
      {/if}
    </div>
  {/if}

  <ul class="kurzfassung">
    {#each regel.kurzfassung as punkt, i (i)}
      <li>{punkt}</li>
    {/each}
  </ul>

  {#if regel.mechanik?.length}
    <h2>{t(sprache, "karte.mechanik")}</h2>
    <table class="mechanik">
      <tbody>
        {#each regel.mechanik as zeile, i (i)}
          <tr>
            <th scope="row">{zeile.betrifft}</th>
            <td>
              <strong>{zeile.effekt}</strong>
              {#if zeile.bedingung}<span class="bedingung">
                  {`– ${zeile.bedingung}`}
                </span>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  {#if regel.beispiele?.length}
    <h2>{t(sprache, "karte.beispiel")}</h2>
    {#each regel.beispiele as b, i (i)}
      <p class="beispiel">{b}</p>
    {/each}
  {/if}

  {#if html}
    <button
      class="volltext-knopf"
      aria-expanded={volltextOffen}
      onclick={umschaltenVolltext}
    >
      {volltextOffen ? "▾" : "▸"}
      {t(sprache, "karte.volltext")} <kbd>Enter</kbd>
    </button>
    {#if volltextOffen}
      <div class="volltext">{@html html}</div>
    {/if}
  {/if}

  {#if zeigeAndere && andere}
    <aside class="andere" lang={sprache === "de" ? "en" : "de"}>
      <h2>
        {andere.titel}
        <span class="sprachkennung">{sprache === "de" ? "EN" : "DE"}</span>
      </h2>
      <ul>
        {#each andere.kurzfassung as punkt, i (i)}
          <li>{punkt}</li>
        {/each}
      </ul>
    </aside>
  {/if}

  {#if verweise.length}
    <p class="verweise">
      {t(sprache, "karte.siehe_auch")}
      {#each verweise as v (v.id)}
        <button class="verweis" onclick={() => oeffne(v.id)}>{v.titel}</button>
      {/each}
    </p>
  {/if}

  <footer class="quelle">
    {t(sprache, "karte.quelle")}: {quelleText}
  </footer>
</article>

<style>
  .karte {
    max-width: 52rem;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.5rem 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 2px solid var(--rahmen);
  }
  h1 {
    margin: 0;
    font-size: 1.6rem;
    line-height: 1.2;
  }
  h2 {
    margin: 1.1rem 0 0.3rem;
    font-size: 0.8rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-leise);
  }
  .kategorie,
  .badge {
    font-size: 0.85rem;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    border: 1px solid currentColor;
  }
  .badge {
    color: var(--akzent);
  }
  .badge.zauber {
    color: var(--k-zauber);
  }
  .leise {
    color: var(--text-leise);
  }
  .aktion {
    margin-left: auto;
    font: inherit;
    font-size: 0.85rem;
    padding: 0.1rem 0.6rem;
    color: var(--text-leise);
    background: none;
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    cursor: pointer;
  }
  .banner {
    display: block;
    width: 100%;
    margin-top: 0.75rem;
    padding: 0.4rem 0.75rem;
    font: inherit;
    text-align: left;
    color: var(--text);
    background: var(--hg-auswahl);
    border: 1px solid var(--akzent);
    border-left-width: 4px;
    border-radius: 6px;
    cursor: pointer;
  }
  .banner.ersetzt {
    border-color: var(--k-zustand);
  }
  .bezug {
    margin-top: 0.75rem;
    padding: 0.4rem 0.75rem;
    color: var(--text-leise);
    background: var(--hg-flaeche);
    border-radius: 6px;
  }
  .bezug ul {
    margin: 0.3rem 0 0;
    color: var(--text);
  }
  .klein {
    font: inherit;
    font-size: 0.85rem;
    color: var(--text-leise);
    background: none;
    border: none;
    cursor: pointer;
  }
  .pin {
    font: inherit;
    font-size: 0.85rem;
    padding: 0.1rem 0.6rem;
    color: var(--text-leise);
    background: none;
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    cursor: pointer;
  }
  .pin[aria-pressed="true"] {
    color: var(--hg);
    background: var(--akzent);
    border-color: var(--akzent);
  }
  .kurzfassung {
    margin: 0.75rem 0 0;
    padding-left: 1.2rem;
    font-size: 1.1rem;
  }
  .kurzfassung li {
    margin: 0.3rem 0;
  }
  .mechanik {
    border-collapse: collapse;
    width: 100%;
  }
  .mechanik th,
  .mechanik td {
    text-align: left;
    padding: 0.25rem 0.5rem 0.25rem 0;
    border-bottom: 1px dotted var(--rahmen);
    vertical-align: top;
  }
  .mechanik th {
    font-weight: normal;
    color: var(--text-leise);
    width: 40%;
  }
  .bedingung {
    color: var(--text-leise);
  }
  .beispiel {
    margin: 0.2rem 0;
    font-style: italic;
  }
  .volltext-knopf {
    margin-top: 1rem;
    font: inherit;
    color: var(--text);
    background: none;
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    padding: 0.2rem 0.6rem;
    cursor: pointer;
  }
  .volltext {
    margin-top: 0.5rem;
    padding: 0.25rem 1rem;
    border-left: 3px solid var(--rahmen);
  }
  .volltext :global(table) {
    border-collapse: collapse;
    margin: 0.5rem 0;
  }
  .volltext :global(th),
  .volltext :global(td) {
    border: 1px solid var(--rahmen);
    padding: 0.2rem 0.5rem;
    text-align: left;
  }
  .andere {
    margin-top: 1rem;
    padding: 0.5rem 1rem;
    background: var(--hg-flaeche);
    border-radius: 6px;
  }
  .andere h2 {
    margin-top: 0.3rem;
  }
  .sprachkennung {
    font-weight: 700;
    color: var(--akzent);
  }
  .verweise {
    margin-top: 1rem;
    color: var(--text-leise);
  }
  .verweis {
    font: inherit;
    color: var(--akzent);
    background: none;
    border: none;
    padding: 0 0.3rem;
    text-decoration: underline;
    cursor: pointer;
  }
  .quelle {
    margin-top: 1.5rem;
    font-size: 0.8rem;
    color: var(--text-leise);
  }
  kbd {
    font-size: 0.75em;
  }
</style>
