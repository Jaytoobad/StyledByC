import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://127.0.0.1:4173' });

test('seasonal theme switches via previewSeason query param', async ({ page }) => {
  await page.goto('/?previewSeason=christmas');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'christmas');
  await expect(page.locator('.sbc-top-banner')).toBeVisible();
  await expect(page.locator('.sbc-logo-sparkle')).toHaveText('✦');
  await expect(page.locator('.sbc-modal-backdrop')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.sbc-modal-title')).toHaveText('Merry Christmas from StyledByC');
  await page.locator('.sbc-btn-primary').click();
  await expect(page).toHaveURL(/.*\/book/);

  await page.goto('/?previewSeason=newyear');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'newyear');
  await expect(page.locator('.sbc-logo-sparkle')).toHaveText('✦✧');
  await expect(page.locator('.sbc-modal-title')).toHaveText('Welcome to a Glowing New Year');
});
