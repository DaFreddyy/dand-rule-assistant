import { expect, test } from "@playwright/test";
import { bereit } from "./hilfen";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await bereit(page);
});

test("tippen → Karte erscheint in unter 1 Sekunde", async ({ page }) => {
  // gemessen ab „App ist da“: der Suchindex entsteht direkt nach dem Start im Leerlauf
  await page.waitForFunction(
    () => document.documentElement.dataset.suchindex === "bereit",
  );
  const start = Date.now();
  await page.keyboard.type("konz");
  await expect(page.locator("#karte-titel")).toHaveText("Konzentration");
  expect(Date.now() - start).toBeLessThan(1000);
});

test("Tastatur: Pfeile, Enter, Esc", async ({ page }) => {
  await page.keyboard.type("rast");
  const liste = page.locator(".treffer");
  await expect(liste.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(liste.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#karte-titel")).toHaveText(
    (await liste.nth(1).locator(".titel").innerText()).trim(),
  );
  await page.keyboard.press("Enter");
  await expect(page.locator(".volltext")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".suche")).toHaveValue("");
  await expect(page.getByText("Schnellzugriff")).toBeVisible();
});

test("Sprachwechsel behält die offene Regel", async ({ page }) => {
  await page.keyboard.type("verg");
  await expect(page.locator("#karte-titel")).toHaveText("Vergiftet");
  await page.keyboard.press("Control+l");
  await expect(page.locator("#karte-titel")).toHaveText("Poisoned");
  await page.keyboard.press("Alt+l");
  await expect(page.locator(".andere h2")).toContainText("Vergiftet");
});

test("Kategorie-Präfix und Filter-Chips", async ({ page }) => {
  await page.keyboard.type("z:");
  await expect(page.locator(".treffer")).toHaveCount(15);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Aktionen/ }).click();
  await expect(page.locator(".treffer")).toHaveCount(13);
});

test("Fokus-Fang: Tippen landet immer in der Suche", async ({ page }) => {
  await page.locator(".detail").click();
  await page.keyboard.type("deck");
  await expect(page.locator(".suche")).toHaveValue("deck");
  await expect(page.locator("#karte-titel")).toHaveText("Deckung");
});
