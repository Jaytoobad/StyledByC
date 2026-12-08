import { expect, test, type Page } from '@playwright/test';
import { AVAILABILITY_FALLBACK } from '../src/config/booking.js';

async function mockServices(page: Page) {
  await page.route('**/api/services', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        services: [
          {
            id: 'brow-wax',
            name: 'Brow Wax',
            category: 'Brows',
            description: 'Test service',
            price: 100,
            duration: 20,
            image: '',
            gallery: [],
            active: true,
          },
        ],
      }),
    });
  });
}

async function mockAvailability(page: Page, slotsForDate: (date: string) => string[]) {
  await page.route('**/api/availability**', async (route) => {
    const url = new URL(route.request().url());
    const from = url.searchParams.get('from');
    if (from) {
      const days = Number(url.searchParams.get('days'));
      const dateResults = Array.from({ length: days }, (_, index) => {
        const date = new Date(`${from}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + index);
        const dateStr = date.toISOString().slice(0, 10);
        return {
          date: dateStr,
          slots: slotsForDate(dateStr).map((startTime) => ({ startTime })),
        };
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, from, days: dateResults }),
      });
      return;
    }

    const date = url.searchParams.get('date') ?? '';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        date,
        slots: slotsForDate(date).map((startTime) => ({ startTime })),
      }),
    });
  });
}

async function openNewClientBooking(page: Page) {
  const servicesResponse = page.waitForResponse(
    (response) => response.url().includes('/api/services') && response.request().method() === 'GET',
  );
  await page.goto('/book');
  await page.getByRole('button', { name: /New client/ }).click();
  await servicesResponse;
  await expect(page.getByRole('heading', { name: /Choose your service/i })).toBeVisible({
    timeout: 15000,
  });
  await page.locator('button.choice', { hasText: 'Brow Wax' }).first().click();
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEgQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function continueToDateTime(page: Page) {
  await page.getByLabel(/None of these apply to me/i).check();
  await page.getByRole('button', { name: /Continue/i }).click();
  await expect(page.getByRole('heading', { name: /Brow photos/i })).toBeVisible();

  const fileInputs = page.locator('input[type="file"]');
  await fileInputs.nth(0).setInputFiles({
    name: 'photo1.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  await expect(page.getByRole('button', { name: /Remove/i })).toHaveCount(1);
  await fileInputs.nth(2).setInputFiles({
    name: 'photo2.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  await expect(page.getByRole('button', { name: /Remove/i })).toHaveCount(2);
  await page.getByLabel(/I agree to share these photos for assessment/i).check();
  await page.getByRole('button', { name: /Continue/i }).click();
  await expect(page.getByRole('heading', { name: /Pick your date and time/i })).toBeVisible();
}

test.describe('booking flow smoke (mocked API)', () => {
  test('walks through questionnaire and photo step including "none apply"', async ({ page }) => {
    await mockServices(page);
    await mockAvailability(page, () => ['13:30', '15:30']);

    await page.route('**/api/bookings', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      const body = route.request().postDataJSON() as any;
      expect(Array.isArray(body.photos)).toBeTruthy();
      expect(body.photos.length).toBe(2);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          booking: {
            ref: 'STC-TEST1234',
            status: 'pending_approval',
            service: 'Brow Wax',
            price: 100,
          },
        }),
      });
    });

    await openNewClientBooking(page);
    await continueToDateTime(page);

    const dateButtons = page.locator('.time-chip');
    await expect(dateButtons.first()).toBeVisible();
    await dateButtons.first().click();
    await page.getByRole('button', { name: /1:30/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();

    await page.getByLabel(/Full name/i).fill('Test Client');
    await page.getByLabel(/Email address/i).fill('test@example.com');
    await page.getByLabel(/Phone number/i).fill('+233200000000');
    await page.getByRole('button', { name: /Continue/i }).click();

    // Review & submit
    await expect(page.getByRole('heading', { name: /Review & send request/i })).toBeVisible();
    await page.getByLabel(/I have read and agree/i).check();
    await page.getByRole('button', { name: /Send request/i }).click();
    await expect(page.getByText(/Request sent/i)).toBeVisible();
  });

  test('hides fully booked dates and occupied times', async ({ page }) => {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const openDates = Array.from({ length: AVAILABILITY_FALLBACK.daysAhead }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    }).filter((date) => {
      const day = new Date(`${date}T00:00:00Z`).getUTCDay();
      return (
        AVAILABILITY_FALLBACK.openDays.includes(day) &&
        !AVAILABILITY_FALLBACK.blockedDates?.includes(date)
      );
    });
    const fullyBookedDate = openDates[0];
    const partiallyBookedDate = openDates[1];
    if (!fullyBookedDate || !partiallyBookedDate) {
      throw new Error('The availability test requires at least two open dates.');
    }

    await mockServices(page);
    await mockAvailability(page, (date) => (date === partiallyBookedDate ? ['15:30'] : []));
    await openNewClientBooking(page);
    await continueToDateTime(page);

    const fullyBookedLabel = new Date(`${fullyBookedDate}T00:00:00`).toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    await expect(page.getByRole('button', { name: fullyBookedLabel })).toHaveCount(0);
    const dateButtons = page.locator('.time-chip');
    await expect(dateButtons).toHaveCount(1);
    await dateButtons.first().click();
    await expect(page.getByRole('button', { name: /3:30/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /1:30/i })).toHaveCount(0);
  });
});
