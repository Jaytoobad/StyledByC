import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  availabilityCoversBooking,
  bookingSlotEndTime,
  getAvailableBookingStartTimes,
  isAllowedBookingTime,
} from '../src/lib/booking-slots.js';

describe('restricted booking slots', () => {
  it('allows only the two owner-approved start times', () => {
    assert.strictEqual(isAllowedBookingTime('13:30'), true);
    assert.strictEqual(isAllowedBookingTime('15:30'), true);
    assert.strictEqual(isAllowedBookingTime('13:00'), false);
    assert.strictEqual(isAllowedBookingTime('14:30'), false);
  });

  it('covers the 1:30 PM appointment with contiguous open hourly intervals', () => {
    assert.strictEqual(
      availabilityCoversBooking('13:30', [
        { startTime: '13:00', endTime: '14:00' },
        { startTime: '14:00', endTime: '15:00' },
      ]),
      true,
    );
  });

  it('covers the 3:30 PM appointment with contiguous open hourly intervals', () => {
    assert.strictEqual(
      availabilityCoversBooking('15:30', [
        { startTime: '15:00', endTime: '16:00' },
        { startTime: '16:00', endTime: '17:00' },
      ]),
      true,
    );
  });

  it('rejects closed gaps and unsupported times', () => {
    assert.strictEqual(
      availabilityCoversBooking('13:30', [
        { startTime: '13:00', endTime: '14:00' },
        { startTime: '14:30', endTime: '15:00' },
      ]),
      false,
    );
    assert.strictEqual(
      availabilityCoversBooking('14:00', [{ startTime: '14:00', endTime: '16:00' }]),
      false,
    );
  });

  it('does not return booking times that have already been taken', () => {
    const intervals = [
      { startTime: '13:00', endTime: '14:00' },
      { startTime: '14:00', endTime: '15:00' },
      { startTime: '15:00', endTime: '16:00' },
      { startTime: '16:00', endTime: '17:00' },
    ];

    assert.deepStrictEqual(
      getAvailableBookingStartTimes('2026-12-08', intervals, new Set(['13:30'])),
      ['15:30'],
    );
    assert.deepStrictEqual(
      getAvailableBookingStartTimes('2026-12-08', intervals, new Set(['13:30', '15:30'])),
      [],
    );
  });

  it('returns the one-hour end time for each allowed start', () => {
    assert.strictEqual(bookingSlotEndTime('13:30'), '14:30');
    assert.strictEqual(bookingSlotEndTime('15:30'), '16:30');
    assert.throws(() => bookingSlotEndTime('14:00'));
  });
});
