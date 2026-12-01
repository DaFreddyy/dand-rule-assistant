import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validiere } from "./validate-lib.ts";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..");
const erg = validiere(wurzel);

for (const b of erg.befunde) {
  console.log(`${b.art === "fehler" ? "✗" : "!"} ${b.datei}: ${b.meldung}`);
}
const { nurDe, nurEn } = erg.paritaet;
console.log(
  `\n${erg.dateien} Dateien · ${erg.eintraege.de} Einträge DE · ${erg.eintraege.en} Einträge EN`,
);
if (nurDe.length || nurEn.length) {
  console.log(`Parität: ${nurDe.length} nur DE, ${nurEn.length} nur EN`);
  for (const id of nurDe) console.log(`  nur DE: ${id}`);
  for (const id of nurEn) console.log(`  nur EN: ${id}`);
} else {
  console.log("Parität DE/EN: vollständig");
}
const fehler = erg.befunde.filter((b) => b.art === "fehler").length;
if (fehler || nurDe.length || nurEn.length) {
  console.error(`\nValidierung fehlgeschlagen (${fehler} Fehler).`);
  process.exit(1);
}
console.log("Validierung erfolgreich.");
