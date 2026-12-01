import { expect, test, type Page } from "@playwright/test";
import { bereit } from "./hilfen";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await bereit(page);
});

async function legePatzerAn(page: Page) {
  await page.keyboard.press("Control+n");
  await page.getByLabel("Titel").fill("Patzer");
  await page
    .getByLabel(/Kurzfassung/)
    .fill("Natürliche 1: Waffe fällt zu Boden\nGilt nur im Nahkampf");
  await page.getByPlaceholder("SRD-Regel suchen …").fill("kritisch");
  await page
    .locator(".vorschlaege button", { hasText: /^\s*Kritischer Treffer\s/ })
    .click();
  await page.getByLabel(/Andere Namen/).fill("Fumble");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#karte-titel")).toHaveText("Patzer");
}

test("anlegen, finden, Bezug sehen, übersteht Neuladen", async ({ page }) => {
  await legePatzerAn(page);
  await expect(page.locator(".karte .badge")).toContainText("Hausregel");
  await expect(page.locator(".bezug")).toContainText("Kritischer Treffer");

  await page.keyboard.press("Escape");
  await page.keyboard.type("fumble");
  await expect(page.locator(".treffer").first()).toContainText("Patzer");

  await page.keyboard.press("Escape");
  await page.keyboard.type("kritischer treffer");
  await expect(page.locator("#karte-titel")).toHaveText("Kritischer Treffer");
  await expect(page.locator(".banner")).toContainText("Patzer");

  await page.reload();
  await bereit(page);
  await page.keyboard.type("patz");
  await expect(page.locator("#karte-titel")).toHaveText("Patzer");
  await page.getByRole("button", { name: /^Hausregeln/ }).click();
  await expect(page.locator(".treffer")).toHaveCount(1);
});

test("fehlende Übersetzung: Fallback mit Badge, dann übersetzen", async ({
  page,
}) => {
  await legePatzerAn(page);
  await page.keyboard.press("Control+l");
  await expect(page.locator("#karte-titel")).toHaveText("Patzer");
  await expect(page.locator(".karte")).toContainText("DE only");

  await page.keyboard.press("Control+e");
  await expect(page.getByLabel("Title")).toHaveValue("Patzer");
  await page.getByLabel("Title").fill("Fumble");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#karte-titel")).toHaveText("Fumble");
  await expect(page.locator(".karte")).not.toContainText("DE only");

  await page.keyboard.press("Control+l");
  await expect(page.locator("#karte-titel")).toHaveText("Patzer");
});

test("bearbeiten, löschen und rückgängig", async ({ page }) => {
  await legePatzerAn(page);
  await page.keyboard.press("Control+e");
  await page.getByLabel("Titel").fill("Patzer (neu)");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#karte-titel")).toHaveText("Patzer (neu)");

  await page.keyboard.press("Control+e");
  await page.getByRole("button", { name: "Löschen" }).click();
  await expect(page.locator(".meldung")).toContainText("gelöscht");
  await page.keyboard.type("patz");
  await expect(page.locator(".treffer", { hasText: "Patzer" })).toHaveCount(0);

  await page.locator(".meldung button").click();
  await page.keyboard.press("Escape");
  await page.keyboard.type("patz");
  await expect(page.locator(".treffer").first()).toContainText("Patzer (neu)");
});

test("Pflichtfelder werden geprüft, Esc bricht ab", async ({ page }) => {
  await page.keyboard.press("Control+n");
  await page.getByLabel("Titel").fill("Ohne Inhalt");
  await page.keyboard.press("Control+s");
  await expect(page.locator(".fehler")).toContainText("Kurzfassung");
  await page.keyboard.press("Escape");
  await expect(page.locator(".editor")).toHaveCount(0);
});

test("kaputte Einträge in der Datei: Warnung statt Absturz", async ({
  page,
}) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "regel-assistent.datei.custom_rules.de.json",
      JSON.stringify({
        eintraege: [
          {
            id: "custom:rule/gut",
            titel: "Gute Regel",
            kategorie: "mechanik",
            kurzfassung: ["ok"],
            quelle: { typ: "custom" },
          },
          { id: "kaputt", titel: "" },
        ],
      }),
    ),
  );
  await page.reload();
  await bereit(page);
  await expect(page.locator(".fuss .warnung")).toContainText("1 ungültige");
  await page.keyboard.type("gute regel");
  await expect(page.locator("#karte-titel")).toHaveText("Gute Regel");
});
