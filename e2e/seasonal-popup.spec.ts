import { test, expect, type Browser } from '@playwright/test';

test.use({ baseURL: 'http://127.0.0.1:4173' });

async function openSite(browser: Browser, isoDate: string, path = '/') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(isoDate));
  await page.goto(path);
  return { context, page };
}

test('a client opening the site on a Christmas date sees the greeting, with no preview link', async ({
  browser,
}) => {
  const { context, page } = await openSite(browser, '2026-12-05T10:00:00Z');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'christmas');
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.sbc-modal-title')).toHaveText('Merry Christmas');

  // Closing it, then browsing around the same visit, does not bring it back.
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Services', exact: true }).first().click();
  await expect(page).toHaveURL(/\/services/);
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await context.close();
});

test('the next visit (a new browser session) shows the greeting again', async ({ browser }) => {
  const first = await openSite(browser, '2026-12-05T10:00:00Z');
  await expect(first.page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
  await first.context.close();

  const second = await openSite(browser, '2026-12-06T10:00:00Z');
  await expect(second.page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
  await second.context.close();
});

test('New Year greeting from 1 to 7 January, nothing from 8 January', async ({ browser }) => {
  const ny = await openSite(browser, '2027-01-03T10:00:00Z');
  await expect(ny.page.locator('.sbc-modal-title')).toHaveText('Happy New Year', {
    timeout: 5000,
  });
  await ny.context.close();

  const after = await openSite(browser, '2027-01-08T10:00:00Z');
  await after.page.waitForTimeout(1800);
  await expect(after.page.locator('html')).not.toHaveAttribute('data-season', /.+/);
  await expect(after.page.getByRole('dialog')).toHaveCount(0);
  await after.context.close();
});

test('the greeting never interrupts booking or payment pages', async ({ browser }) => {
  for (const path of ['/book', '/pay/TESTREF']) {
    const { context, page } = await openSite(browser, '2026-12-05T10:00:00Z', path);
    await page.waitForTimeout(1800);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await context.close();
  }
});
