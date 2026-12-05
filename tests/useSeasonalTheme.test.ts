import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveSeason,
  getDaysUntilChristmas,
  getNewYearLabel,
  getSeasonPhase,
  greetingStorageKey,
  hasSeenGreeting,
  isGreetingSuppressedPath,
  isThemeSuppressedPath,
  markGreetingSeen,
  msUntilNextUtcMidnight,
  readPreviewSeason,
} from '../src/lib/season';
import { getSeasonCopy } from '../src/lib/season-copy';

const utc = (y: number, m: number, d: number, h = 0, min = 0, s = 0) =>
  new Date(Date.UTC(y, m - 1, d, h, min, s));

describe('getActiveSeason', () => {
  it('returns christmas for every day in December, up to the last second of 31 Dec', () => {
    assert.equal(getActiveSeason(utc(2026, 12, 1)), 'christmas');
    assert.equal(getActiveSeason(utc(2026, 12, 15)), 'christmas');
    assert.equal(getActiveSeason(utc(2026, 12, 31, 23, 59, 59)), 'christmas');
  });

  it('returns newyear from 1 Jan through the end of 7 Jan', () => {
    assert.equal(getActiveSeason(utc(2027, 1, 1, 0, 0, 0)), 'newyear');
    assert.equal(getActiveSeason(utc(2027, 1, 4)), 'newyear');
    assert.equal(getActiveSeason(utc(2027, 1, 7, 23, 59, 59)), 'newyear');
  });

  it('returns none from 8 Jan, and before December', () => {
    assert.equal(getActiveSeason(utc(2027, 1, 8, 0, 0, 0)), 'none');
    assert.equal(getActiveSeason(utc(2027, 1, 31)), 'none');
    assert.equal(getActiveSeason(utc(2027, 6, 20)), 'none');
    assert.equal(getActiveSeason(utc(2026, 11, 30, 23, 59, 59)), 'none');
  });

  it('flips at midnight UTC (midnight in Accra) whatever the visitor time zone is', () => {
    // 23:30 on 31 Dec in New York is already 1 Jan in Accra.
    assert.equal(getActiveSeason(new Date('2027-01-01T04:30:00Z')), 'newyear');
    // 19:00 on 31 Dec in Accra is still 31 Dec, even though it is 1 Jan in Tokyo.
    assert.equal(getActiveSeason(new Date('2026-12-31T19:00:00Z')), 'christmas');
  });
});

describe('getSeasonPhase and countdown', () => {
  it('counts down to Christmas, marks the day, then switches to the afterglow', () => {
    assert.equal(getSeasonPhase('christmas', utc(2026, 12, 5)), 'countdown');
    assert.equal(getSeasonPhase('christmas', utc(2026, 12, 24)), 'countdown');
    assert.equal(getSeasonPhase('christmas', utc(2026, 12, 25)), 'day');
    assert.equal(getSeasonPhase('christmas', utc(2026, 12, 26)), 'after');
    assert.equal(getSeasonPhase('none', utc(2026, 12, 5)), 'none');
  });

  it('computes whole days until 25 December', () => {
    assert.equal(getDaysUntilChristmas(utc(2026, 12, 5)), 20);
    assert.equal(getDaysUntilChristmas(utc(2026, 12, 24)), 1);
    assert.equal(getDaysUntilChristmas(utc(2026, 12, 25)), 0);
    assert.equal(getDaysUntilChristmas(utc(2026, 12, 29)), 0);
    assert.equal(getDaysUntilChristmas(utc(2027, 1, 2)), 0);
  });

  it('welcomes in the right year', () => {
    assert.equal(getNewYearLabel(utc(2027, 1, 3)), 2027);
    assert.equal(getNewYearLabel(utc(2026, 12, 20)), 2027);
  });
});

describe('msUntilNextUtcMidnight', () => {
  it('returns the time left until the next UTC midnight', () => {
    assert.equal(msUntilNextUtcMidnight(utc(2026, 12, 31, 23, 0, 0)), 60 * 60 * 1000);
    assert.equal(msUntilNextUtcMidnight(utc(2026, 12, 5, 0, 0, 0)), 24 * 60 * 60 * 1000);
  });
});

describe('route rules', () => {
  it('keeps admin and payment routes free of the theme', () => {
    for (const path of ['/admin', '/admin/overview', '/pay/ABC123', '/checkout/ABC123']) {
      assert.equal(isThemeSuppressedPath(path), true, path);
    }
    for (const path of ['/', '/services', '/guide', '/book', '/my-bookings', '/payments']) {
      assert.equal(isThemeSuppressedPath(path), false, path);
    }
  });

  it('keeps the pop-up away from booking, payment and admin routes', () => {
    for (const path of [
      '/admin/overview',
      '/pay/ABC',
      '/checkout/ABC',
      '/book',
      '/book/new',
      '/booking-confirmation',
      '/my-bookings',
    ]) {
      assert.equal(isGreetingSuppressedPath(path), true, path);
    }
    for (const path of ['/', '/services', '/guide']) {
      assert.equal(isGreetingSuppressedPath(path), false, path);
    }
  });
});

describe('readPreviewSeason', () => {
  it('accepts only known values', () => {
    assert.equal(readPreviewSeason('?previewSeason=christmas'), 'christmas');
    assert.equal(readPreviewSeason('?previewSeason=newyear'), 'newyear');
    assert.equal(readPreviewSeason('?previewSeason=none'), 'none');
    assert.equal(readPreviewSeason('?previewSeason=easter'), null);
    assert.equal(readPreviewSeason(''), null);
  });
});

describe('greeting memory', () => {
  const makeStorage = () => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  };

  it('remembers a greeting per season and year', () => {
    const storage = makeStorage();
    const key = greetingStorageKey('christmas', utc(2026, 12, 5));
    assert.equal(hasSeenGreeting(key, storage), false);
    markGreetingSeen(key, storage);
    assert.equal(hasSeenGreeting(key, storage), true);
    assert.equal(hasSeenGreeting(greetingStorageKey('newyear', utc(2027, 1, 2)), storage), false);
    assert.equal(
      hasSeenGreeting(greetingStorageKey('christmas', utc(2027, 12, 5)), storage),
      false,
    );
  });

  it('never throws when storage is blocked or missing', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    assert.equal(hasSeenGreeting('k', broken), false);
    assert.doesNotThrow(() => markGreetingSeen('k', broken));
    assert.equal(hasSeenGreeting('k', null), false);
    assert.doesNotThrow(() => markGreetingSeen('k', null));
  });
});

describe('getSeasonCopy', () => {
  it('uses Christmas wording before and on the day, and a year-end greeting after it', () => {
    const before = getSeasonCopy({
      season: 'christmas',
      phase: 'countdown',
      daysUntilChristmas: 20,
      newYear: 2027,
    });
    assert.equal(before.title, 'Merry Christmas');
    assert.equal(before.pill, '20 days to Christmas');

    const eve = getSeasonCopy({
      season: 'christmas',
      phase: 'countdown',
      daysUntilChristmas: 1,
      newYear: 2027,
    });
    assert.equal(eve.pill, 'Christmas Eve');

    const day = getSeasonCopy({
      season: 'christmas',
      phase: 'day',
      daysUntilChristmas: 0,
      newYear: 2027,
    });
    assert.equal(day.pill, 'Christmas Day');

    const after = getSeasonCopy({
      season: 'christmas',
      phase: 'after',
      daysUntilChristmas: 0,
      newYear: 2027,
    });
    assert.equal(after.title, 'Happy Holidays');
    assert.ok(!after.bannerText.includes('Merry Christmas'));
  });

  it('names the new year', () => {
    const copy = getSeasonCopy({
      season: 'newyear',
      phase: 'day',
      daysUntilChristmas: 0,
      newYear: 2027,
    });
    assert.equal(copy.title, 'Happy New Year');
    assert.ok(copy.bannerText.includes('2027'));
    assert.equal(copy.pill, 'Cheers to 2027');
  });
});
