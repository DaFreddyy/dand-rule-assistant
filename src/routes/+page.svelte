<script lang="ts">
  import { onMount, tick } from "svelte";
  import { t } from "$lib/i18n";
  import { ladeRegelwerke } from "$lib/daten";
  import type { Filter, Treffer } from "$lib/search/suche";
  import type { Kategorie, Regel, Sprache } from "$lib/types";
  import RegelKarte from "$lib/components/RegelKarte.svelte";
  import PinLeiste from "$lib/components/PinLeiste.svelte";
  import SzenenPanel from "$lib/components/SzenenPanel.svelte";
  import {
    VORLAGEN,
    bereinige,
    pinUmschalten,
    szeneSpeichern,
    szenenName,
    type Szene,
  } from "$lib/szenen";
  import { ladeJson, speichereJson } from "$lib/speicher";
  import HausregelEditor from "$lib/components/HausregelEditor.svelte";
  import {
    ausFormular,
    einfuegen,
    ladeHausregeln,
    leereDatei,
    neueId,
    type Formular,
  } from "$lib/hausregeln";
  import type { Hausregeln } from "$lib/daten";
  import {
    oeffneDatenordner,
    aufApiAnfragen,
    aufDeeplinks,
    apiInfo,
  } from "$lib/tauri";
  import { beantworte, leseDeeplink } from "$lib/api";
  import { oeffneUrl } from "$lib/tauri";
  import { NAMENSNENNUNG } from "$lib/lizenz";
  import { pruefeUpdate, type UpdateErgebnis } from "$lib/update";
  import { lies, speichere } from "$lib/einstellungen";
  import {
    istTauri,
    setzeImmerImVordergrund,
    aufGlobalenHotkey,
  } from "$lib/tauri";

  let hausregeln = $state<Hausregeln>({ de: [], en: [] });
  const werke = $derived(ladeRegelwerke(hausregeln));
  let hausFehler = $state<
    { sprache: Sprache; id: string; meldungen: string[] }[]
  >([]);
  let fehlerOffen = $state(false);
  let editor = $state<{ regel?: Regel; zuSrd?: string } | null>(null);
  let api = $state<{ port: number; aktiv: boolean; url: string } | null>(null);
  let update = $state<UpdateErgebnis | "laeuft" | null>(null);

  async function sucheUpdate() {
    update = "laeuft";
    update = await pruefeUpdate(version);
  }

  /** Teilt einen Text an URLs auf, damit diese klickbar werden. */
  function mitLinks(text: string): { text: string; url?: string }[] {
    return text
      .split(/(https:\/\/[^\s)]+[^\s).,])/)
      .map((teil) =>
        teil.startsWith("https://")
          ? { text: teil, url: teil }
          : { text: teil },
      );
  }
  const FILTER: Exclude<Filter, null>[] = [
    "zustand",
    "aktion",
    "mechanik",
    "zauber",
    "ausruestung",
    "magisch",
    "waffenmeisterschaft",
    "kreatur",
    "klasse",
    "herkunft",
    "talent",
    "haus",
  ];

  let sprache = $state<Sprache>(lies("sprache", "de"));
  let thema = $state<"dunkel" | "hell">(lies("thema", "dunkel"));
  let zoom = $state<number>(lies("zoom", 100));
  let vordergrund = $state<boolean>(lies("vordergrund", false));
  let suche = $state("");
  let filter = $state<Filter>(null);
  let ausgewaehlt = $state<string | null>(null);
  let volltextOffen = $state(false);
  let zeigeAndere = $state(false);
  let hilfeOffen = $state(false);
  let version = $state("dev");
  let pins = $state<string[]>([]);
  let eigeneSzenen = $state<Szene[]>([]);
  let szenenOffen = $state(false);
  let szenenGeladen = false;
  let meldung = $state<{ text: string; rueckgaengig?: () => void } | null>(
    null,
  );
  let meldungTimer: ReturnType<typeof setTimeout> | undefined;
  let suchfeld: HTMLInputElement;
  let liste: HTMLElement | undefined = $state();

  const werk = $derived(werke[sprache]);
  const andereSprache = $derived<Sprache>(sprache === "de" ? "en" : "de");
  const aktiv = $derived(suche.trim() !== "" || filter !== null);
  const bevorzugt = $derived(new Set(pins));
  const treffer = $derived<Treffer[]>(
    aktiv ? werk.suche.suche(suche, { filter, limit: 60, bevorzugt }) : [],
  );
  const alleSzenen = $derived<Szene[]>(
    [...eigeneSzenen].reverse().concat(VORLAGEN),
  );
  const istGueltig = (id: string) =>
    werke.de.regeln.has(id) || werke.en.regeln.has(id);
  const regel = $derived<Regel | undefined>(
    ausgewaehlt ? werk.regeln.get(ausgewaehlt) : undefined,
  );
  const anzahlJeFilter = $derived(
    Object.fromEntries(
      FILTER.map((f) => [
        f,
        [...werk.regeln.values()].filter((r) =>
          f === "haus" ? r.quelle.typ === "custom" : r.kategorie === f,
        ).length,
      ]),
    ) as Record<Exclude<Filter, null>, number>,
  );
  const schnellzugriff = $derived(
    (["zustand", "aktion"] as Kategorie[]).map((k) => ({
      kategorie: k,
      regeln: [...werk.regeln.values()]
        .filter((r) => r.kategorie === k)
        .sort((a, b) => a.titel.localeCompare(b.titel, sprache)),
    })),
  );

  // Jede neue Eingabe (oder neuer Filter) wählt automatisch den besten Treffer aus.
  let letzteAnfrage = "";
  $effect(() => {
    const anfrage = `${filter}|${suche}`;
    const neueAnfrage = anfrage !== letzteAnfrage;
    letzteAnfrage = anfrage;
    if (!aktiv || !treffer.length) return;
    // Neue Eingabe → bester Treffer. Gleiche Eingabe, aber Trefferliste hat sich geändert
    // (z. B. Hausregeln nachgeladen) und die Auswahl ist nicht mehr drin → ebenfalls bester Treffer.
    const auswahlWeg =
      !ausgewaehlt || !treffer.some((tr) => tr.id === ausgewaehlt);
    if (neueAnfrage || auswahlWeg) {
      ausgewaehlt = treffer[0].id;
      volltextOffen = false;
      if (neueAnfrage) liste?.scrollTo({ top: 0 });
    }
  });

  $effect(() => {
    document.documentElement.lang = sprache;
    document.documentElement.dataset.thema = thema;
    document.documentElement.style.fontSize = `${zoom}%`;
    speichere({ sprache, thema, zoom, vordergrund });
  });

  // Pins und Szenen speichern (kurz verzögert, damit schnelles Umpinnen nur einmal schreibt)
  let speicherTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const datei = {
      version: 1 as const,
      aktiv: [...pins],
      szenen: $state.snapshot(eigeneSzenen),
    };
    if (!szenenGeladen) return;
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(() => speichereJson("szenen.json", datei), 300);
  });

  async function ladeAlleHausregeln() {
    const [de, en] = await Promise.all([
      ladeJson("custom_rules.de.json"),
      ladeJson("custom_rules.en.json"),
    ]);
    const erg = { de: ladeHausregeln(de), en: ladeHausregeln(en) };
    hausregeln = { de: erg.de.eintraege, en: erg.en.eintraege };
    hausFehler = (["de", "en"] as Sprache[]).flatMap((sp) =>
      erg[sp].fehler.map((f) => ({ sprache: sp, ...f })),
    );
  }

  onMount(() => {
    // Hausregeln laden – und erneut, wenn man ins Fenster zurückkehrt (z. B. nach Bearbeiten im Editor)
    ladeAlleHausregeln();
    const beiFokus = () => {
      if (!editor) ladeAlleHausregeln();
    };
    window.addEventListener("focus", beiFokus);
    ladeJson("szenen.json").then((roh) => {
      const datei = bereinige(roh, istGueltig);
      pins = datei.aktiv;
      eigeneSzenen = datei.szenen;
      szenenGeladen = true;
    });
    suchfeld.focus();
    // Suchindex der aktiven Sprache sofort, den der anderen im Leerlauf aufbauen
    const leerlauf = (fn: () => void) =>
      "requestIdleCallback" in window
        ? requestIdleCallback(fn, { timeout: 2000 })
        : setTimeout(fn, 300);
    leerlauf(() => {
      werke[sprache].suche.vorbereiten();
      document.documentElement.dataset.suchindex = "bereit"; // für Tests und Messungen
      leerlauf(() => werke[andereSprache].suche.vorbereiten());
    });
    if (!istTauri()) return () => window.removeEventListener("focus", beiFokus);
    import("@tauri-apps/api/app").then(
      async ({ getVersion }) => (version = await getVersion()),
    );
    if (vordergrund) setzeImmerImVordergrund(true);
    const abmelden = aufGlobalenHotkey(fokussiereSuche);
    const abmeldenApi = aufApiAnfragen((anfrage) =>
      beantworte(anfrage, {
        werke,
        sprache,
        version,
        pins,
        eigeneSzenen: $state.snapshot(eigeneSzenen) as Szene[],
        oeffne: (id, sp) => {
          if (sp) sprache = sp;
          editor = null;
          oeffne(id);
        },
        setzePins: (ids) => (pins = ids),
      }),
    );
    const abmeldenLinks = aufDeeplinks(verarbeiteDeeplink);
    apiInfo().then((info) => (api = info));
    return () => {
      abmelden();
      abmeldenApi();
      abmeldenLinks();
      window.removeEventListener("focus", beiFokus);
    };
  });

  function verarbeiteDeeplink(url: string) {
    const link = leseDeeplink(url);
    if (!link) return;
    editor = null;
    if (link.aktion === "suchen") {
      filter = null;
      suche = link.text;
      fokussiereSuche();
      return;
    }
    if (link.sprache) sprache = link.sprache;
    if (werke[sprache].regeln.has(link.id)) oeffne(link.id);
    else zeigeMeldung(t(sprache, "api.unbekannt").replace("{id}", link.id));
  }

  function fokussiereSuche() {
    suchfeld.focus();
    suchfeld.select();
  }

  function waehle(id: string) {
    ausgewaehlt = id;
    volltextOffen = false;
    suchfeld.focus();
  }

  async function oeffne(id: string) {
    suche = "";
    filter = null;
    await tick();
    waehle(id);
  }

  async function bewege(schritt: number) {
    const ids = aktiv
      ? treffer.map((tr) => tr.id)
      : schnellzugriff.flatMap((g) => g.regeln.map((r) => r.id));
    if (!ids.length) return;
    const i = ids.indexOf(ausgewaehlt ?? "");
    const neu = i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + schritt));
    ausgewaehlt = ids[neu];
    volltextOffen = false;
    await tick();
    liste
      ?.querySelector(
        '[aria-selected="true"], [aria-pressed="true"].schnell-chip',
      )
      ?.scrollIntoView({
        block: "nearest",
      });
  }

  function zeigeMeldung(text: string, rueckgaengig?: () => void) {
    clearTimeout(meldungTimer);
    meldung = { text, rueckgaengig };
    meldungTimer = setTimeout(() => (meldung = null), 6000);
  }

  function rueckgaengig() {
    meldung?.rueckgaengig?.();
    meldung = null;
  }

  function titelVon(id: string): string | undefined {
    return (
      werk.regeln.get(id)?.titel ?? werke[andereSprache].regeln.get(id)?.titel
    );
  }

  function umschaltenPin(id: string) {
    const vorher = [...pins];
    const erg = pinUmschalten(pins, id);
    pins = erg.pins;
    if (erg.verdraengt) {
      zeigeMeldung(
        t(sprache, "pins.verdraengt").replace(
          "{titel}",
          titelVon(erg.verdraengt) ?? "",
        ),
        () => {
          pins = vorher;
        },
      );
    }
  }

  function ladeSzene(szene: Szene) {
    const vorher = [...pins];
    pins = szene.ids.filter(istGueltig);
    szenenOffen = false;
    if (pins.length) oeffne(pins[0]);
    zeigeMeldung(
      t(sprache, "szenen.geladen").replace(
        "{name}",
        szenenName(szene, sprache),
      ),
      () => {
        pins = vorher;
      },
    );
    suchfeld.focus();
  }

  function speichereSzene(name: string) {
    eigeneSzenen = szeneSpeichern(eigeneSzenen, name, pins);
    zeigeMeldung(
      t(sprache, "szenen.gespeichert").replace("{name}", name.trim()),
    );
  }

  function loescheSzene(name: string) {
    const vorher = [...eigeneSzenen];
    eigeneSzenen = eigeneSzenen.filter((s) => s.name !== name);
    zeigeMeldung(t(sprache, "szenen.geloescht").replace("{name}", name), () => {
      eigeneSzenen = vorher;
    });
  }

  // ---------------------------------------------------------------- Hausregeln

  function oeffneEditor() {
    if (regel?.quelle.typ === "custom") editor = { regel };
    else if (regel) editor = { zuSrd: regel.id };
    else editor = {};
  }

  async function speichereHausregel(f: Formular) {
    const bestehend = editor?.regel;
    const vergeben = (id: string) =>
      werke.de.regeln.has(id) || werke.en.regeln.has(id);
    const id = bestehend?.id ?? neueId(f.titel, f.kategorie, vergeben);
    const neu = ausFormular(f, id);
    const liste = einfuegen(hausregeln[sprache], neu);
    hausregeln = { ...hausregeln, [sprache]: liste };
    await speichereJson(`custom_rules.${sprache}.json`, {
      ...leereDatei(sprache),
      eintraege: liste,
    });
    editor = null;
    await oeffne(id);
    zeigeMeldung(t(sprache, "haus.gespeichert").replace("{titel}", neu.titel));
  }

  async function loescheHausregel(id: string) {
    const vorher = $state.snapshot(hausregeln) as Hausregeln;
    const titel = werk.regeln.get(id)?.titel ?? id;
    const ohne = {
      de: hausregeln.de.filter((r) => r.id !== id),
      en: hausregeln.en.filter((r) => r.id !== id),
    };
    const schreibe = async (h: Hausregeln) => {
      hausregeln = h;
      for (const sp of ["de", "en"] as Sprache[]) {
        await speichereJson(`custom_rules.${sp}.json`, {
          ...leereDatei(sp),
          eintraege: h[sp],
        });
      }
    };
    editor = null;
    ausgewaehlt = null;
    pins = pins.filter((p) => p !== id);
    await schreibe(ohne);
    suchfeld.focus();
    zeigeMeldung(t(sprache, "haus.geloescht").replace("{titel}", titel), () => {
      schreibe(vorher);
    });
  }

  function setzeFilter(f: Filter) {
    filter = filter === f ? null : f;
    suchfeld.focus();
  }

  function tasten(e: KeyboardEvent) {
    if (editor) return; // der Editor behandelt seine Tasten selbst
    const strg = e.ctrlKey || e.metaKey;
    const taste = e.key.toLowerCase();
    const imSuchfeld = document.activeElement === suchfeld;
    const inAnderemFeld =
      !imSuchfeld &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches("input, textarea");

    if (fehlerOffen && e.key === "Escape") {
      e.preventDefault();
      fehlerOffen = false;
      return;
    }
    if (hilfeOffen && (e.key === "Escape" || e.key === "?")) {
      e.preventDefault();
      hilfeOffen = false;
      return;
    }
    if (szenenOffen && e.key === "Escape") {
      e.preventDefault();
      szenenOffen = false;
      suchfeld.focus();
      return;
    }
    if (
      szenenOffen &&
      !inAnderemFeld &&
      !e.altKey &&
      !strg &&
      /^Digit[1-9]$/.test(e.code)
    ) {
      const szene = alleSzenen[Number(e.code.slice(5)) - 1];
      if (szene) {
        e.preventDefault();
        ladeSzene(szene);
        return;
      }
    }
    if (inAnderemFeld) return; // z. B. Szenenname tippen – nichts abfangen
    if (strg && taste === "n") {
      e.preventDefault();
      szenenOffen = false;
      editor = {};
      return;
    }
    if (strg && taste === "e") {
      e.preventDefault();
      szenenOffen = false;
      oeffneEditor();
      return;
    }
    if (strg && taste === "p") {
      e.preventDefault(); // verhindert auch den Druckdialog
      if (regel) umschaltenPin(regel.id);
    } else if (
      e.altKey &&
      !strg &&
      !e.shiftKey &&
      /^Digit[1-6]$/.test(e.code)
    ) {
      e.preventDefault();
      const id = pins[Number(e.code.slice(5)) - 1];
      if (id) oeffne(id);
    } else if (e.altKey && !strg && taste === "s") {
      e.preventDefault();
      szenenOffen = !szenenOffen;
    } else if (strg && taste === "z" && meldung?.rueckgaengig) {
      e.preventDefault();
      rueckgaengig();
    } else if (strg && taste === "l") {
      e.preventDefault();
      sprache = andereSprache;
    } else if (e.altKey && !strg && taste === "l") {
      e.preventDefault();
      zeigeAndere = !zeigeAndere;
    } else if ((strg && taste === "k") || (e.key === "/" && !imSuchfeld)) {
      e.preventDefault();
      fokussiereSuche();
    } else if (strg && (e.key === "+" || e.key === "=")) {
      e.preventDefault();
      zoom = Math.min(200, zoom + 10);
    } else if (strg && e.key === "-") {
      e.preventDefault();
      zoom = Math.max(70, zoom - 10);
    } else if (strg && e.key === "0") {
      e.preventDefault();
      zoom = 100;
    } else if (e.altKey && e.shiftKey && /^Digit[0-9]$/.test(e.code)) {
      e.preventDefault();
      const n = Number(e.code.slice(5)) || 10; // Alt+Shift+0 = 10. Filter
      setzeFilter(n === 1 ? null : (FILTER[n - 2] ?? filter));
    } else if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "PageDown" ||
      e.key === "PageUp"
    ) {
      e.preventDefault();
      bewege({ ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]!);
    } else if (e.key === "Enter" && regel) {
      e.preventDefault();
      volltextOffen = !volltextOffen;
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (aktiv) {
        suche = "";
        filter = null;
      } else if (volltextOffen) volltextOffen = false;
      else ausgewaehlt = null;
      fokussiereSuche();
    } else if (e.key === "?" && !suche) {
      e.preventDefault();
      hilfeOffen = true;
    } else if (e.key.length === 1 && !strg && !e.altKey && !imSuchfeld) {
      suchfeld.focus(); // globaler Fokus-Fang: das Zeichen landet in der Suche
    }
  }

  function hervorheben(
    titel: string,
    begriffe: string[],
  ): { text: string; treffer: boolean }[] {
    if (!begriffe.length) return [{ text: titel, treffer: false }];
    return titel.split(/(\s+)/).map((wort) => {
      const w = wort
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "");
      return {
        text: wort,
        treffer: begriffe.some(
          (b) => b.length > 1 && w.startsWith(b.slice(0, 3)),
        ),
      };
    });
  }

  function umschaltenVordergrund() {
    vordergrund = !vordergrund;
    setzeImmerImVordergrund(vordergrund);
  }
</script>

<svelte:window onkeydown={tasten} />

<div class="app">
  <header class="kopf">
    <input
      bind:this={suchfeld}
      bind:value={suche}
      type="search"
      class="suche"
      placeholder={t(sprache, "suche.platzhalter")}
      aria-label={t(sprache, "suche.label")}
      aria-controls="trefferliste"
      autocomplete="off"
      spellcheck="false"
    />
    <div class="sprache" role="group" aria-label={t(sprache, "sprache.label")}>
      <button aria-pressed={sprache === "de"} onclick={() => (sprache = "de")}>
        DE
      </button>
      <button aria-pressed={sprache === "en"} onclick={() => (sprache = "en")}>
        EN
      </button>
    </div>
    <button
      class="symbol"
      title={t(sprache, "ansicht.thema")}
      aria-label={t(sprache, "ansicht.thema")}
      onclick={() => (thema = thema === "dunkel" ? "hell" : "dunkel")}
    >
      {thema === "dunkel" ? "☀" : "☾"}
    </button>
    {#if istTauri()}
      <button
        class="symbol"
        aria-pressed={vordergrund}
        title={t(sprache, "ansicht.vordergrund")}
        aria-label={t(sprache, "ansicht.vordergrund")}
        onclick={umschaltenVordergrund}
      >
        ⇱
      </button>
    {/if}
    <button
      class="symbol"
      title={t(sprache, "hilfe.titel")}
      aria-label={t(sprache, "hilfe.titel")}
      onclick={() => (hilfeOffen = !hilfeOffen)}
    >
      ?
    </button>
  </header>

  <nav class="filter" aria-label={t(sprache, "filter.label")}>
    <button
      class="chip"
      aria-pressed={filter === null}
      onclick={() => setzeFilter(null)}
    >
      {t(sprache, "filter.alle")}
    </button>
    {#each FILTER as f (f)}
      <button
        class="chip"
        aria-pressed={filter === f}
        disabled={anzahlJeFilter[f] === 0}
        onclick={() => setzeFilter(f)}
      >
        {t(sprache, `filterchip.${f}`)}
        <span class="anzahl">{anzahlJeFilter[f]}</span>
      </button>
    {/each}
  </nav>

  <PinLeiste
    {pins}
    {sprache}
    {ausgewaehlt}
    {szenenOffen}
    {titelVon}
    {oeffne}
    loese={umschaltenPin}
    umschaltenSzenen={() => (szenenOffen = !szenenOffen)}
  />

  <main class="inhalt">
    <section
      class="liste"
      id="trefferliste"
      aria-label={t(sprache, "suche.label")}
      bind:this={liste}
    >
      {#if aktiv}
        <div role="listbox" aria-label={t(sprache, "suche.label")}>
          {#each treffer as tr (tr.id)}
            <button
              role="option"
              aria-selected={tr.id === ausgewaehlt}
              class="treffer"
              onclick={() => waehle(tr.id)}
            >
              <span class="titel">
                {#each hervorheben(tr.titel, tr.begriffe) as teil, i (i)}{#if teil.treffer}<b>
                      {teil.text}
                    </b>{:else}{teil.text}{/if}{/each}
              </span>
              <span class="kat kat-{tr.kategorie}">
                {#if tr.konzentration}<abbr
                    class="marker"
                    title={t(sprache, "zauber.konzentration")}
                  >
                    {t(sprache, "zauber.k")}
                  </abbr>{/if}
                {#if tr.ritual}<abbr
                    class="marker"
                    title={t(sprache, "zauber.ritual")}
                  >
                    R
                  </abbr>{/if}
                {t(sprache, `kategorie.${tr.kategorie}`)}
              </span>
            </button>
          {:else}
            <p class="leer">{t(sprache, "suche.keine_treffer")}</p>
          {/each}
        </div>
      {:else}
        <h2 class="start">{t(sprache, "start.titel")}</h2>
        {#each schnellzugriff as gruppe (gruppe.kategorie)}
          <h3 class="kat-{gruppe.kategorie}">
            {t(
              sprache,
              gruppe.kategorie === "zustand"
                ? "start.zustaende"
                : "start.aktionen",
            )}
          </h3>
          <div class="schnell">
            {#each gruppe.regeln as r (r.id)}
              <button
                class="chip schnell-chip"
                aria-pressed={r.id === ausgewaehlt}
                onclick={() => waehle(r.id)}
              >
                {r.titel}
              </button>
            {/each}
          </div>
        {/each}
      {/if}
    </section>

    <section class="detail" aria-live="polite">
      {#if editor}
        {#key editor}
          <HausregelEditor
            {sprache}
            {werk}
            regel={editor.regel}
            zuSrd={editor.zuSrd}
            speichere={speichereHausregel}
            loesche={editor.regel
              ? () => loescheHausregel(editor!.regel!.id)
              : undefined}
            abbrechen={() => {
              editor = null;
              suchfeld.focus();
            }}
          />
        {/key}
      {:else if regel}
        <RegelKarte
          {regel}
          {sprache}
          andere={werke[andereSprache].regeln.get(regel.id)}
          {zeigeAndere}
          {volltextOffen}
          titelVon={(id) => werk.regeln.get(id)?.titel}
          {oeffne}
          umschaltenVolltext={() => (volltextOffen = !volltextOffen)}
          angeheftet={pins.includes(regel.id)}
          umschaltenPin={() => umschaltenPin(regel!.id)}
          hausregeln={werk.hausregelnZu.get(regel.id) ?? []}
          bezug={regel.ueberschreibt
            ? werk.regeln.get(regel.ueberschreibt)
            : undefined}
          bearbeiten={oeffneEditor}
        />
      {/if}
    </section>
  </main>

  <footer class="fuss">
    <span>
      v{version} · {werk.regeln.size}
      {sprache === "de" ? "Regeln" : "rules"} · <kbd>?</kbd>
      {#if hausFehler.length}
        · <button class="fusslink warnung" onclick={() => (fehlerOffen = true)}>
          ⚠ {t(sprache, "haus.ungueltig").replace(
            "{n}",
            String(hausFehler.length),
          )}
        </button>
      {/if}
      {#if istTauri()}
        · <button class="fusslink" onclick={oeffneDatenordner}>
          {t(sprache, "haus.ordner")}
        </button>
      {/if}
    </span>
    <span>{t(sprache, "lizenz.kurz")}</span>
  </footer>

  {#if szenenOffen}
    <SzenenPanel
      szenen={alleSzenen}
      {sprache}
      pinsVorhanden={pins.length > 0}
      {titelVon}
      lade={ladeSzene}
      speichere={speichereSzene}
      loesche={loescheSzene}
      schliesse={() => {
        szenenOffen = false;
        suchfeld.focus();
      }}
    />
  {/if}

  {#if meldung}
    <div class="meldung" role="status">
      {meldung.text}
      {#if meldung.rueckgaengig}
        <button onclick={rueckgaengig}>
          {t(sprache, "meldung.rueckgaengig")} <kbd>Strg+Z</kbd>
        </button>
      {/if}
    </div>
  {/if}

  {#if fehlerOffen}
    <div
      class="hilfe"
      role="dialog"
      aria-label={t(sprache, "haus.ungueltig_titel")}
    >
      <h2>{t(sprache, "haus.ungueltig_titel")}</h2>
      {#each hausFehler as f (f.sprache + f.id)}
        <p><strong>custom_rules.{f.sprache}.json · {f.id}</strong></p>
        <ul>
          {#each f.meldungen as m (m)}<li>{m}</li>{/each}
        </ul>
      {/each}
      <button onclick={() => (fehlerOffen = false)}>
        {t(sprache, "hilfe.schliessen")}
      </button>
    </div>
  {/if}

  {#if hilfeOffen}
    <div class="hilfe" role="dialog" aria-label={t(sprache, "hilfe.titel")}>
      <h2>{t(sprache, "hilfe.titel")}</h2>
      <dl>
        <dt>A–Z</dt>
        <dd>{t(sprache, "taste.tippen")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>K</kbd> · <kbd>/</kbd></dt>
        <dd>{t(sprache, "taste.suche")}</dd>
        <dt><kbd>↑</kbd> <kbd>↓</kbd></dt>
        <dd>{t(sprache, "taste.pfeile")}</dd>
        <dt><kbd>Enter</kbd></dt>
        <dd>{t(sprache, "taste.enter")}</dd>
        <dt><kbd>Esc</kbd></dt>
        <dd>{t(sprache, "taste.esc")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>L</kbd></dt>
        <dd>{t(sprache, "taste.sprache")}</dd>
        <dt><kbd>Alt</kbd>+<kbd>L</kbd></dt>
        <dd>{t(sprache, "taste.andere")}</dd>
        <dt><kbd>Alt</kbd>+<kbd>⇧</kbd>+<kbd>1–0</kbd></dt>
        <dd>{t(sprache, "taste.filter")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>+</kbd> <kbd>-</kbd> <kbd>0</kbd></dt>
        <dd>{t(sprache, "taste.zoom")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd></dt>
        <dd>{t(sprache, "taste.global")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>P</kbd></dt>
        <dd>{t(sprache, "taste.pin")}</dd>
        <dt><kbd>Alt</kbd>+<kbd>1–6</kbd></dt>
        <dd>{t(sprache, "taste.pin_oeffnen")}</dd>
        <dt><kbd>Alt</kbd>+<kbd>S</kbd> → <kbd>1–9</kbd></dt>
        <dd>{t(sprache, "taste.szene")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>N</kbd></dt>
        <dd>{t(sprache, "taste.neu")}</dd>
        <dt><kbd>Strg</kbd>+<kbd>E</kbd></dt>
        <dd>{t(sprache, "taste.bearbeiten")}</dd>
        <dt>z: verg</dt>
        <dd>{t(sprache, "taste.praefix")}</dd>
      </dl>
      <section class="ueber">
        <h2>
          {t(sprache, "ueber.titel")} <span class="version">v{version}</span>
        </h2>
        <p class="leise">{t(sprache, "ueber.untertitel")}</p>
        <p class="knoepfe">
          <button onclick={sucheUpdate} disabled={update === "laeuft"}>
            {t(
              sprache,
              update === "laeuft" ? "update.laeuft" : "update.pruefen",
            )}
          </button>
          {#if istTauri()}
            <button onclick={oeffneDatenordner}>
              {t(sprache, "haus.ordner")}
            </button>
          {/if}
        </p>
        {#if update && update !== "laeuft"}
          {@const u = update}
          <p class="update" role="status">
            {#if u.status === "neuer"}
              {t(sprache, "update.neuer").replace("{v}", u.neueste)}
              <button onclick={() => oeffneUrl(u.url)}>
                {t(sprache, "update.oeffnen")}
              </button>
            {:else if u.status === "aktuell"}
              {t(sprache, "update.aktuell").replace("{v}", u.neueste)}
            {:else if u.status === "keine"}
              {t(sprache, "update.keine")}
            {:else}
              {t(sprache, "update.fehler").replace("{m}", u.meldung)}
            {/if}
          </p>
        {/if}
        <h3>{t(sprache, "ueber.namensnennung")}</h3>
        {#each [sprache, sprache === "de" ? "en" : "de"] as sp (sp)}
          <p class="namensnennung" lang={sp}>
            {#each mitLinks(NAMENSNENNUNG[sp as "de" | "en"]) as teil, i (i)}{#if teil.url}<a
                  href={teil.url}
                  onclick={(e) => {
                    e.preventDefault();
                    oeffneUrl(teil.url!);
                  }}
                >
                  {teil.text}
                </a>{:else}{teil.text}{/if}{/each}
          </p>
        {/each}
      </section>
      {#if api}
        <p class="api-info">
          {t(sprache, api.aktiv ? "api.aktiv" : "api.inaktiv")}
          <code>{api.url}</code> · <code>dndregel://open/&lt;id&gt;</code>
        </p>
      {/if}
      <button onclick={() => (hilfeOffen = false)}>
        {t(sprache, "hilfe.schliessen")} <kbd>Esc</kbd>
      </button>
    </div>
  {/if}
</div>

<style>
  :global(:root) {
    --hg: #121212;
    --hg-flaeche: #1f1f1f;
    --hg-auswahl: #2c2a24;
    --text: #e8e6e3;
    --text-leise: #a9a7a3;
    --akzent: #f0b429;
    --rahmen: #3a3a3a;
    --k-zustand: #ff8f8f;
    --k-aktion: #7cc7ff;
    --k-mechanik: #b7e07a;
    --k-zauber: #d3a6ff;
    --k-ausruestung: #f5c27a;
    --k-waffenmeisterschaft: #ffb3d9;
    --k-magisch: #7fe0d0;
    --k-kreatur: #ffa66e;
    --k-klasse: #f0b8ff;
    --k-herkunft: #9fe0a0;
    --k-talent: #ffd479;
    font-family: "Atkinson Hyperlegible", "Segoe UI", system-ui, sans-serif;
    line-height: 1.5;
    color: var(--text);
    background: var(--hg);
    color-scheme: dark;
  }
  :global(:root[data-thema="hell"]) {
    --hg: #fafaf8;
    --hg-flaeche: #efeee9;
    --hg-auswahl: #fff3d1;
    --text: #161616;
    --text-leise: #545454;
    --akzent: #8a5a00;
    --rahmen: #c4c4c4;
    --k-zustand: #b3261e;
    --k-aktion: #0b5cad;
    --k-mechanik: #3f6b00;
    --k-zauber: #6b2fb3;
    --k-ausruestung: #8a4b00;
    --k-waffenmeisterschaft: #a1145f;
    --k-magisch: #00695c;
    --k-kreatur: #a33d00;
    --k-klasse: #8a2aa8;
    --k-herkunft: #2f7a33;
    --k-talent: #8a5d00;
    color-scheme: light;
  }
  :global(body) {
    margin: 0;
    font-size: 1.0625rem;
  }
  :global(.kat-zustand) {
    color: var(--k-zustand);
  }
  :global(.kat-aktion) {
    color: var(--k-aktion);
  }
  :global(.kat-mechanik) {
    color: var(--k-mechanik);
  }
  :global(.kat-zauber) {
    color: var(--k-zauber);
  }
  :global(.kat-ausruestung) {
    color: var(--k-ausruestung);
  }
  :global(.kat-waffenmeisterschaft) {
    color: var(--k-waffenmeisterschaft);
  }
  :global(.kat-magisch) {
    color: var(--k-magisch);
  }
  :global(.kat-klasse) {
    color: var(--k-klasse);
  }
  :global(.kat-herkunft) {
    color: var(--k-herkunft);
  }
  :global(.kat-talent) {
    color: var(--k-talent);
  }
  :global(.kat-kreatur) {
    color: var(--k-kreatur);
  }
  :global(kbd) {
    padding: 0 0.3em;
    border: 1px solid var(--rahmen);
    border-radius: 4px;
    font-family: inherit;
    font-size: 0.85em;
  }

  .app {
    display: grid;
    grid-template-rows: auto auto auto 1fr auto;
    height: 100vh;
    overflow: hidden;
  }
  .kopf {
    display: flex;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem 0.4rem;
  }
  .suche {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-size: 1.3rem;
    padding: 0.45rem 0.75rem;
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
  .sprache button,
  .symbol {
    font: inherit;
    font-weight: 700;
    min-width: 2.6rem;
    padding: 0 0.6rem;
    color: var(--text-leise);
    background: var(--hg-flaeche);
    border: 2px solid var(--rahmen);
    border-radius: 6px;
    cursor: pointer;
  }
  .sprache button:first-child {
    border-radius: 6px 0 0 6px;
  }
  .sprache button:last-child {
    border-radius: 0 6px 6px 0;
    border-left: none;
  }
  .sprache button[aria-pressed="true"],
  .symbol[aria-pressed="true"] {
    color: var(--hg);
    background: var(--akzent);
    border-color: var(--akzent);
  }
  .filter {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    padding: 0 0.75rem 0.5rem;
    border-bottom: 1px solid var(--rahmen);
  }
  .chip {
    font: inherit;
    font-size: 0.85rem;
    padding: 0.1rem 0.65rem;
    color: var(--text);
    background: var(--hg-flaeche);
    border: 1px solid var(--rahmen);
    border-radius: 999px;
    cursor: pointer;
  }
  .chip[aria-pressed="true"] {
    color: var(--hg);
    background: var(--akzent);
    border-color: var(--akzent);
  }
  .chip:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .anzahl {
    opacity: 0.7;
    font-size: 0.8em;
  }
  .inhalt {
    display: grid;
    grid-template-columns: minmax(16rem, 22rem) 1fr;
    min-height: 0;
  }
  .liste,
  .detail {
    overflow-y: auto;
    min-height: 0;
  }
  .liste {
    border-right: 1px solid var(--rahmen);
    padding: 0.35rem 0;
  }
  .detail {
    padding: 1rem 1.5rem 2rem;
  }
  .treffer {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    width: 100%;
    padding: 0.3rem 0.75rem;
    font: inherit;
    text-align: left;
    color: var(--text);
    background: none;
    border: none;
    border-left: 4px solid transparent;
    cursor: pointer;
  }
  .treffer[aria-selected="true"] {
    background: var(--hg-auswahl);
    border-left-color: var(--akzent);
  }
  .treffer .titel b {
    color: var(--akzent);
  }
  .kat {
    font-size: 0.75rem;
    white-space: nowrap;
  }
  .marker {
    display: inline-block;
    min-width: 1.1em;
    margin-right: 0.2rem;
    padding: 0 0.2rem;
    font-weight: 700;
    text-align: center;
    text-decoration: none;
    color: var(--hg);
    background: var(--k-zauber);
    border-radius: 3px;
  }
  .leer {
    padding: 0.5rem 0.75rem;
    color: var(--text-leise);
  }
  .start {
    margin: 0.25rem 0.75rem;
    font-size: 0.8rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-leise);
  }
  h3 {
    margin: 0.6rem 0.75rem 0.3rem;
    font-size: 0.95rem;
  }
  .schnell {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    padding: 0 0.75rem;
  }
  .fuss {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.3rem 0.75rem;
    font-size: 0.75rem;
    color: var(--text-leise);
    border-top: 1px solid var(--rahmen);
  }
  .fusslink {
    font: inherit;
    color: var(--text-leise);
    background: none;
    border: none;
    padding: 0;
    text-decoration: underline;
    cursor: pointer;
  }
  .warnung {
    color: var(--k-zustand);
  }
  .meldung {
    position: fixed;
    bottom: 2.5rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 1rem;
    background: var(--hg-flaeche);
    border: 1px solid var(--akzent);
    border-radius: 8px;
    box-shadow: 0 4px 20px rgb(0 0 0 / 0.4);
    z-index: 20;
  }
  .meldung button {
    font: inherit;
    color: var(--akzent);
    background: none;
    border: 1px solid var(--akzent);
    border-radius: 6px;
    padding: 0.1rem 0.6rem;
    cursor: pointer;
  }
  .hilfe {
    position: fixed;
    top: 8%;
    left: 50%;
    transform: translateX(-50%);
    width: min(34rem, 90vw);
    max-height: 84vh;
    overflow-y: auto;
    padding: 1rem 1.5rem;
    background: var(--hg-flaeche);
    border: 2px solid var(--akzent);
    border-radius: 8px;
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.5);
  }
  .ueber {
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--rahmen);
  }
  .ueber h3 {
    margin: 0.75rem 0 0.25rem;
    font-size: 0.85rem;
    color: var(--text-leise);
  }
  .version,
  .leise {
    color: var(--text-leise);
    font-weight: normal;
  }
  .knoepfe {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .namensnennung {
    margin: 0.3rem 0;
    font-size: 0.8rem;
    line-height: 1.4;
    color: var(--text-leise);
  }
  .namensnennung a {
    color: var(--akzent);
  }
  .api-info {
    font-size: 0.85rem;
    color: var(--text-leise);
  }
  .hilfe h2 {
    margin-top: 0;
  }
  .hilfe dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.3rem 1rem;
  }
  .hilfe dd {
    margin: 0;
  }
  .hilfe button {
    font: inherit;
    color: var(--text);
    background: none;
    border: 1px solid var(--rahmen);
    border-radius: 6px;
    padding: 0.2rem 0.75rem;
    cursor: pointer;
  }
  @media (max-width: 900px) {
    .inhalt {
      grid-template-columns: 1fr;
      grid-template-rows: minmax(8rem, 35%) 1fr;
    }
    .liste {
      border-right: none;
      border-bottom: 1px solid var(--rahmen);
    }
  }
</style>
