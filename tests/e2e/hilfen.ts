import { expect, type Page } from "@playwright/test";

/** Wartet, bis die App gestartet ist (Svelte hat gemountet und Einstellungen angewendet). */
export async function bereit(page: Page): Promise<void> {
  await expect(page.locator(".suche")).toBeVisible();
  await page.waitForFunction(
    () => document.documentElement.dataset.thema !== undefined,
  );
}
