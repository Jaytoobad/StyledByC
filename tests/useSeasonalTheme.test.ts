import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getActiveSeason } from '../src/hooks/useSeasonalTheme';

describe('getActiveSeason', () => {
  it('returns christmas for every day in December', () => {
    assert.equal(getActiveSeason(new Date(2026, 11, 1)), 'christmas');
    assert.equal(getActiveSeason(new Date(2026, 11, 15)), 'christmas');
    assert.equal(getActiveSeason(new Date(2026, 11, 31)), 'christmas');
  });

  it('returns newyear for January 1 through January 7', () => {
    assert.equal(getActiveSeason(new Date(2026, 0, 1)), 'newyear');
    assert.equal(getActiveSeason(new Date(2026, 0, 4)), 'newyear');
    assert.equal(getActiveSeason(new Date(2026, 0, 7)), 'newyear');
  });

  it('returns none from January 8 onward', () => {
    assert.equal(getActiveSeason(new Date(2026, 0, 8)), 'none');
    assert.equal(getActiveSeason(new Date(2026, 0, 31)), 'none');
    assert.equal(getActiveSeason(new Date(2026, 5, 20)), 'none');
    assert.equal(getActiveSeason(new Date(2026, 10, 30)), 'none');
  });
});
