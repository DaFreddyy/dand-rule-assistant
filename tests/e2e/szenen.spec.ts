import { expect, test } from "@playwright/test";
import { bereit } from "./hilfen";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await bereit(page);
});

const pins = (page: import("@playwright/test").Page) =>
  page.locator(".pins .pin .oeffnen");

test("Strg+P heftet an, Alt+1 öffnet, Pins überstehen Neuladen", async ({
  page,
}) => {
  await page.keyboard.type("verg");
  await page.keyboard.press("Control+p");
  await page.keyboard.press("Escape");
  await page.keyboard.type("deck");
  await page.keyboard.press("Control+p");
  await expect(pins(page)).toHaveCount(2);
  await expect(pins(page).nth(0)).toContainText("Vergiftet");

  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+Digit1");
  await expect(page.locator("#karte-titel")).toHaveText("Vergiftet");

  await page.waitForTimeout(400); // Speichern ist um 300 ms verzögert
  await page.reload();
  await bereit(page);
  await expect(pins(page)).toHaveCount(2);
  await expect(pins(page).nth(1)).toContainText("Deckung");
});

test("7. Pin verdrängt den ältesten, Rückgängig stellt ihn wieder her", async ({
  page,
}) => {
  for (const q of [
    "verg",
    "deck",
    "konz",
    "liegen",
    "unsichtb",
    "sturz",
    "ausweich",
  ]) {
    await page.keyboard.press("Escape");
    await page.keyboard.type(q);
    await page.keyboard.press("Control+p");
  }
  await expect(pins(page)).toHaveCount(6);
  await expect(pins(page).first()).toContainText("Deckung");
  await expect(page.locator(".meldung")).toContainText("Vergiftet");
  await page.locator(".meldung button").click();
  await expect(pins(page).first()).toContainText("Vergiftet");
});

test("Szene laden mit Alt+S → Taste, eigene Szene speichern", async ({
  page,
}) => {
  await page.keyboard.press("Alt+s");
  await expect(page.getByRole("dialog", { name: "Szenen" })).toBeVisible();
  await page.keyboard.press("Digit1"); // erste Vorlage: Kampf im Dunkeln
  await expect(pins(page)).toHaveCount(6);
  await expect(pins(page).first()).toContainText("Dunkelheit");
  await expect(page.locator("#karte-titel")).toHaveText("Dunkelheit");

  await page.keyboard.press("Alt+s");
  const name = page.getByPlaceholder("Aktuelle Pins speichern als …");
  await name.fill("Gruft");
  await name.press("Enter");
  await expect(page.locator(".panel li").first()).toContainText("Gruft");
  // Tippen im Namensfeld darf keine Szene laden oder in die Suche springen
  await name.type("12");
  await expect(name).toHaveValue("12");
  await expect(page.locator(".suche")).toHaveValue("");
});
