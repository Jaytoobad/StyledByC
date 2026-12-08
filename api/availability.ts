/**
 * StyledByC — slot availability endpoint.
 *
 * GET /api/availability?date=YYYY-MM-DD
 *
 * Served from the Neon availability table. Confirmed booking times are excluded.
 * Availability is controlled entirely by the admin Availability screen; there are
 * no hardcoded blocked months or dates here.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { and, eq, gte, isNull, lt, or } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { availability, bookings } from '../src/db/schema.js';
import { bookingSlotEndTime, getAvailableBookingStartTimes } from '../src/lib/booking-slots.js';
import { getBookingStartTimes } from '../src/config/booking.js';
import { BOOKING_STATUS } from '../src/lib/status.js';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function looksLikeDate(s: string | null): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }

  const url = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`);
  const date = url.searchParams.get('date');
  const from = url.searchParams.get('from');
  const daysParam = url.searchParams.get('days');
  const isRangeRequest = from !== null;
  const days = Number(daysParam);
  if (
    (isRangeRequest &&
      (!looksLikeDate(from) ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 31 ||
        date !== null)) ||
    (!isRangeRequest && !looksLikeDate(date))
  ) {
    return sendJson(res, 400, { ok: false, error: 'Please provide a valid date.' });
  }

  const startDate = isRangeRequest ? from! : date!;
  const dateStrings = isRangeRequest
    ? Array.from({ length: days }, (_, index) => {
        const day = new Date(`${startDate}T00:00:00Z`);
        day.setUTCDate(day.getUTCDate() + index);
        return day.toISOString().slice(0, 10);
      })
    : [startDate];
  const startOfRange = new Date(`${startDate}T00:00:00Z`);
  const endOfRange = new Date(startOfRange);
  endOfRange.setUTCDate(endOfRange.getUTCDate() + dateStrings.length);

  const slots = await db
    .select()
    .from(availability)
    .where(
      and(
        gte(availability.date, startOfRange),
        lt(availability.date, endOfRange),
        eq(availability.isOpen, true),
      ),
    )
    .orderBy(availability.startTime);

  const openIntervalsByDate = new Map<string, Array<{ startTime: string; endTime: string }>>();
  for (const slot of slots) {
    const slotDate = slot.date.toISOString().slice(0, 10);
    const intervals = openIntervalsByDate.get(slotDate) ?? [];
    intervals.push({ startTime: slot.startTime, endTime: slot.endTime });
    openIntervalsByDate.set(slotDate, intervals);
  }

  const { expireIfNeeded } = await import('../src/lib/expire.js');
  const takenCandidates = await db
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(
      and(
        or(
          and(
            gte(bookings.approvedSlotDate, startOfRange),
            lt(bookings.approvedSlotDate, endOfRange),
            or(
              eq(bookings.status, BOOKING_STATUS.approved_awaiting_payment),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
          and(
            gte(bookings.requestedDate, startOfRange),
            lt(bookings.requestedDate, endOfRange),
            isNull(bookings.approvedSlotDate),
            eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
          ),
        ),
      ),
    );
  await Promise.all(
    takenCandidates.map(async (t) => {
      try {
        await expireIfNeeded(t.id);
      } catch (e) {
        console.error('[availability] expireIfNeeded failed:', e);
      }
    }),
  );

  const taken = await db
    .select({
      approvedSlotDate: bookings.approvedSlotDate,
      approvedSlotTime: bookings.approvedSlotTime,
      requestedDate: bookings.requestedDate,
      requestedTime: bookings.requestedTime,
      status: bookings.status,
    })
    .from(bookings)
    .where(
      and(
        or(
          and(
            gte(bookings.approvedSlotDate, startOfRange),
            lt(bookings.approvedSlotDate, endOfRange),
            or(
              eq(bookings.status, BOOKING_STATUS.confirmed),
              eq(bookings.status, BOOKING_STATUS.approved_awaiting_payment),
              eq(bookings.status, BOOKING_STATUS.paid_needs_attention),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
          and(
            gte(bookings.requestedDate, startOfRange),
            lt(bookings.requestedDate, endOfRange),
            or(
              eq(bookings.status, BOOKING_STATUS.pending_approval),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
        ),
      ),
    );

  const takenTimesByDate = new Map<string, Set<string>>();
  const addTakenTime = (day: Date | null, time: string | null) => {
    if (!day || !time) return;
    const dateKey = day.toISOString().slice(0, 10);
    const times = takenTimesByDate.get(dateKey) ?? new Set<string>();
    times.add(time);
    takenTimesByDate.set(dateKey, times);
  };
  for (const booking of taken) {
    if (
      booking.status === BOOKING_STATUS.confirmed ||
      booking.status === BOOKING_STATUS.approved_awaiting_payment ||
      booking.status === BOOKING_STATUS.paid_needs_attention ||
      booking.status === BOOKING_STATUS.temporarily_reserved
    ) {
      addTakenTime(booking.approvedSlotDate, booking.approvedSlotTime);
    }
    if (
      booking.status === BOOKING_STATUS.pending_approval ||
      booking.status === BOOKING_STATUS.temporarily_reserved
    ) {
      addTakenTime(booking.requestedDate, booking.requestedTime);
    }
  }

  const dayResults = dateStrings.map((dateStr) => {
    const openIntervals = openIntervalsByDate.get(dateStr) ?? [];
    const takenTimes = takenTimesByDate.get(dateStr) ?? new Set<string>();
    const allTimes = getBookingStartTimes(dateStr);
    const availableTimes = getAvailableBookingStartTimes(dateStr, openIntervals, takenTimes);
    return {
      date: dateStr,
      isDayFullyBooked: availableTimes.length === 0 && allTimes.length > 0,
      totalSlots: allTimes.length,
      availableSlots: availableTimes.length,
      slots: availableTimes.map((startTime) => ({
        startTime,
        endTime: bookingSlotEndTime(startTime),
      })),
    };
  });

  if (isRangeRequest) {
    return sendJson(res, 200, { ok: true, from: startDate, days: dayResults });
  }
  return sendJson(res, 200, { ok: true, ...dayResults[0] });
}
