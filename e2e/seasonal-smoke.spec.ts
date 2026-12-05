import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://127.0.0.1:4173' });

test('christmas theme: banner, lights, snow and pop-up, then the booking button works', async ({
  page,
}) => {
  await page.goto('/?previewSeason=christmas');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'christmas');
  await expect(page.locator('.sbc-top-banner')).toBeVisible();
  await expect(page.locator('.sbc-lights')).toBeAttached();
  await expect(page.locator('.sbc-snow')).toBeAttached();
  await expect(page.locator('.sbc-hero-decor')).toBeAttached();
  await expect(page.locator('.sbc-santa-hat')).toBeVisible();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.sbc-modal-title')).toHaveText('Merry Christmas');
  await page.locator('.sbc-modal-cta').click();
  await expect(page).toHaveURL(/.*\/book/);

  // The theme survives in-app navigation, but the pop-up does not follow the visitor around.
  await expect(page.locator('html')).toHaveAttribute('data-season', 'christmas');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('new year theme shows its own pop-up and closes with Escape', async ({ page }) => {
  await page.goto('/?previewSeason=newyear');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'newyear');
  await expect(page.locator('.sbc-santa-hat')).toHaveCount(0);
  await expect(page.locator('.sbc-modal-title')).toHaveText('Happy New Year', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('theme is switched off with ?previewSeason=none', async ({ page }) => {
  await page.goto('/?previewSeason=none');
  await expect(page.locator('html')).not.toHaveAttribute('data-season', /.+/);
  await expect(page.locator('.sbc-top-banner')).toHaveCount(0);
  await expect(page.locator('.sbc-lights')).toHaveCount(0);
});

test('admin and payment pages never get the seasonal theme', async ({ page }) => {
  await page.goto('/admin/overview?previewSeason=christmas');
  await expect(page.locator('html')).not.toHaveAttribute('data-season', /.+/);
  await expect(page.locator('.sbc-top-banner')).toHaveCount(0);
  await expect(page.locator('.sbc-snow')).toHaveCount(0);

  await page.goto('/pay/TESTREF?previewSeason=christmas');
  await expect(page.locator('html')).not.toHaveAttribute('data-season', /.+/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
