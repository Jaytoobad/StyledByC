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
import { and, eq, gte, lt, or, isNull } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { availability, bookings } from '../src/db/schema.js';
import { availabilityCoversBooking, bookingSlotEndTime } from '../src/lib/booking-slots.js';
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
  if (!looksLikeDate(date)) {
    return sendJson(res, 400, { ok: false, error: 'Please provide a valid date.' });
  }
  const dateStr: string = date!;

  const startOfDay = new Date(`${dateStr}T00:00:00Z`);
  const endOfDay = new Date(startOfDay);
  endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

  const slots = await db
    .select()
    .from(availability)
    .where(
      and(
        gte(availability.date, startOfDay),
        lt(availability.date, endOfDay),
        eq(availability.isOpen, true),
      ),
    )
    .orderBy(availability.startTime);

  const openIntervals = slots.map((slot) => ({
    startTime: slot.startTime,
    endTime: slot.endTime,
  }));

  const { expireIfNeeded } = await import('../src/lib/expire.js');
  const takenCandidates = await db
    .select({ id: bookings.id, status: bookings.status, paymentDeadline: bookings.paymentDeadline })
    .from(bookings)
    .where(
      and(
        eq(bookings.approvedSlotDate, startOfDay),
        or(
          eq(bookings.status, BOOKING_STATUS.confirmed),
          eq(bookings.status, BOOKING_STATUS.approved_awaiting_payment),
          eq(bookings.status, BOOKING_STATUS.paid_needs_attention),
          eq(bookings.status, BOOKING_STATUS.pending_approval),
          eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
        ),
      ),
    );
  for (const t of takenCandidates) {
    if (
      (t as any).status === BOOKING_STATUS.approved_awaiting_payment ||
      (t as any).status === BOOKING_STATUS.temporarily_reserved
    ) {
      try {
        await expireIfNeeded((t as any).id);
      } catch (e) {
        console.error('[availability] expireIfNeeded failed:', e);
      }
    }
  }

  // Also check and expire temporarily_reserved bookings keyed by requestedDate only
  const requestedCandidates = await db
    .select({ id: bookings.id, status: bookings.status, reservedUntil: bookings.reservedUntil })
    .from(bookings)
    .where(
      and(
        eq(bookings.requestedDate, startOfDay),
        or(
          eq(bookings.status, BOOKING_STATUS.pending_approval),
          eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
        ),
        isNull(bookings.approvedSlotDate),
      ),
    );
  for (const t of requestedCandidates) {
    if (
      (t as any).status === BOOKING_STATUS.temporarily_reserved &&
      (t as any).reservedUntil &&
      new Date((t as any).reservedUntil).getTime() < new Date().getTime()
    ) {
      try {
        await expireIfNeeded((t as any).id);
      } catch (e) {
        console.error('[availability] expireIfNeeded (requested) failed:', e);
      }
    }
  }
  const taken = await db
    .select({ approvedSlotTime: bookings.approvedSlotTime, requestedTime: bookings.requestedTime })
    .from(bookings)
    .where(
      and(
        or(
          and(
            eq(bookings.approvedSlotDate, startOfDay),
            or(
              eq(bookings.status, BOOKING_STATUS.confirmed),
              eq(bookings.status, BOOKING_STATUS.approved_awaiting_payment),
              eq(bookings.status, BOOKING_STATUS.paid_needs_attention),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
          and(
            eq(bookings.requestedDate, startOfDay),
            or(
              eq(bookings.status, BOOKING_STATUS.pending_approval),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
        ),
      ),
    );
  const takenTimes = new Set(
    taken
      .map((r: any) => r.approvedSlotTime ?? r.requestedTime)
      .filter(Boolean),
  );

  const allTimes = getBookingStartTimes(dateStr);
  const availableTimes = allTimes.filter(
    (time) =>
      availabilityCoversBooking(time, openIntervals) && !takenTimes.has(time),
  );
  const isDayFullyBooked = availableTimes.length === 0 && allTimes.length > 0;

  return sendJson(res, 200, {
    ok: true,
    date: dateStr,
    isDayFullyBooked,
    totalSlots: allTimes.length,
    availableSlots: availableTimes.length,
    slots: availableTimes.map((startTime) => ({
      startTime,
      endTime: bookingSlotEndTime(startTime),
    })),
  });
}
