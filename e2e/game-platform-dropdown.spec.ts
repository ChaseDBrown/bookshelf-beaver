import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://openlibrary.org/**', (route) => route.abort());
  await page.route('https://musicbrainz.org/**', (route) => route.abort());
  await page.route('https://www.wikidata.org/**', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    window.localStorage.clear();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('bookshelf-beaver');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });
  await page.reload();
  await expect(page.getByText('Bookshelf Beaver')).toBeVisible();
});

test('AddTitleModal shows filtered console dropdown with Other… and matching digital storefronts for games', async ({
  page,
}) => {
  await page.getByRole('banner').getByRole('button', { name: 'Add Title' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Title' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Video Game' }).click();
  await dialog.getByPlaceholder(/Search Wikidata/i).fill('Elden');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();

  await dialog.getByText('Elden Ring').click();

  // Physical dropdown filters out PC and keeps consoles + Other…
  const consoleSelect = dialog.getByRole('combobox', { name: 'Format / Console' });
  await expect(consoleSelect).toBeVisible();
  const options = await consoleSelect.locator('option').allTextContents();
  expect(options).toEqual(['PS5', 'PS4', 'Xbox Series X', 'Other…']);
  await expect(consoleSelect).toHaveValue('PS5');

  // Selecting Other… reveals a custom input and persists the custom value
  await consoleSelect.selectOption('__other__');
  const customInput = dialog.getByPlaceholder(/Switch, PS5, Custom edition/i);
  await expect(customInput).toBeVisible();
  await customInput.fill('PS5 Steelbook');

  // Digital storefront suggestions exclude Nintendo eShop for Elden Ring
  const digitalOptions = await dialog.locator('#add-digital-options option').evaluateAll((els) =>
    els.map((el) => (el as HTMLOptionElement).value),
  );
  expect(digitalOptions).toEqual([
    'Steam',
    'PlayStation Store',
    'GOG',
    'Epic Games',
    'Xbox Digital',
  ]);

  await dialog.getByRole('button', { name: 'Add to Collection' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Added "Elden Ring"');
});

test('TitleDetailModal Add Holding uses game console dropdown and aligned Storefront / Library label', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^Video Games\b/ }).click();
  await page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Add Holding' }).click();

  // Digital mode shows aligned Storefront / Library label and matching storefronts
  await expect(dialog.getByText('Storefront / Library')).toBeVisible();

  // Switching to Physical reveals console dropdown without PC
  await dialog.getByRole('button', { name: 'Physical' }).click();
  const consoleSelect = dialog.getByRole('combobox', { name: 'Format / Console' });
  await expect(consoleSelect).toBeVisible();
  const options = await consoleSelect.locator('option').allTextContents();
  expect(options).toEqual(['Nintendo Switch', 'PS5', 'PS4', 'Xbox Series X', 'Xbox One', 'Other…']);
});
