/**
 * StyledByC — Admin bookings API
 *
 * POST /api/admin/bookings
 * Body: { action: 'list'|'approve'|'reject'|'cancel'|'update-notes'|'stats', ref?, ... }
 *
 * GET /api/admin/bookings?action=details&ref=xxx
 * Returns booking details with photos (consolidated from bookings-details.ts).
 *
 * Authorized solely by the HttpOnly admin_session cookie. No bearer-token
 * header, body token, or ADMIN_API_TOKEN fallback is accepted.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { and, desc, eq, gte, ilike, lt, or, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import { bookings, bookingPhotos, adminAuditLogs, availability } from '../../src/db/schema.js';
import { authorize, validateCsrf } from '../_lib/admin-auth.js';
import { sendSms } from '../_lib/sms.js';
import { checkRateLimit } from '../_lib/rate-limit.js';
import * as templates from '../../src/lib/sms-templates.js';
import { BOOKING_STATUS } from '../../src/lib/status.js';

const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function looksLikeDate(s: string | null): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function mapRow(r: any) {
  return {
    ref: r.ref,
    createdAt: r.createdAt?.toISOString?.() || r.createdAt,
    name: r.name,
    email: r.email,
    phone: r.phone,
    clientType: r.clientType || undefined,
    service: r.serviceName,
    date:
      r.approvedSlotDate?.toISOString?.().slice(0, 10) ||
      r.requestedDate?.toISOString?.().slice(0, 10) ||
      '',
    time: r.approvedSlotTime || r.requestedTime || '',
    price: r.servicePriceGhs ?? null,
    paymentOption: r.paymentOption,
    amountPaid: r.amountPaid ?? null,
    balanceDue: r.balanceDue ?? null,
    paymentReference: r.paymentReference || undefined,
    paymentStatus: r.paymentStatus || undefined,
    paidAt: r.paidAt?.toISOString?.() || r.paidAt,
    status: r.status,
    questionnaire: r.questionnaire || undefined,
    internalNotes: r.internalNotes || undefined,
    ownerNote: r.ownerNote || undefined,
    approvedSlotDate: r.approvedSlotDate?.toISOString?.() || r.approvedSlotDate,
    approvedSlotTime: r.approvedSlotTime,
    paymentDeadline: r.paymentDeadline?.toISOString?.() || r.paymentDeadline,
    payToken: r.payToken,
  };
}

function getPaymentLink(
  req: IncomingMessage,
  row: { ref: string; payToken?: string | null },
): string | undefined {
  const host = String(req.headers.host || process.env.VERCEL_URL || '').trim();
  if (!host || !row.payToken) return undefined;
  const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http:' : 'https:';
  return new URL(
    `/checkout/${encodeURIComponent(row.ref)}?t=${encodeURIComponent(row.payToken)}`,
    `${protocol}//${host}`,
  ).toString();
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const method = (req.method || 'GET').toUpperCase();
  const url = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`);
  const action = (url.searchParams.get('action') || '').toLowerCase();

  // GET /api/admin/bookings?action=details&ref=xxx (consolidated from bookings-details.ts)
  if (method === 'GET' && action === 'details') {
    const auth = await authorize(req);
    if (!auth.authorized) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const ref = url.searchParams.get('ref') || '';
    if (!ref) {
      return sendJson(res, 400, { ok: false, error: 'Missing ref.' });
    }
    try {
      const [row] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
      if (!row) {
        return sendJson(res, 404, { ok: false, error: 'Booking not found.' });
      }
      const photos = await db
        .select()
        .from(bookingPhotos)
        .where(eq(bookingPhotos.bookingId, row.id));
      return sendJson(res, 200, {
        ok: true,
        booking: { ...mapRow(row), id: row.id },
        photos: photos.map((photo) => ({
          id: photo.id,
          position: photo.position,
          mimeType: photo.mimeType,
        })),
      });
    } catch (e) {
      console.error('[admin/bookings] details error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to load booking.' });
    }
  }

  if (method === 'GET' && action === 'availability-list') {
    const auth = await authorize(req);
    if (!auth.authorized) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const date = url.searchParams.get('date');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const conditions: any[] = [];
    if (date && looksLikeDate(date)) {
      const start = new Date(`${date}T00:00:00Z`);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      conditions.push(and(gte(availability.date, start), lt(availability.date, end)));
    } else if (from && looksLikeDate(from) && to && looksLikeDate(to)) {
      conditions.push(
        and(
          gte(availability.date, new Date(`${from}T00:00:00Z`)),
          lt(availability.date, new Date(`${to}T00:00:00Z`)),
        ),
      );
    }
    try {
      const rows = await db
        .select()
        .from(availability)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(availability.date, availability.startTime);
      return sendJson(res, 200, { ok: true, availability: rows });
    } catch (e) {
      console.error('[admin/bookings] availability list error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to list availability.' });
    }
  }

  if (method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }

  const auth = await authorize(req);
  if (!auth.authorized) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
  }
  if (!auth.userId) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
  }

  const userId = auth.userId as string;
  const rl = await checkRateLimit(`user:${userId}:admin-bookings`, 60, {
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter || 60));
    return sendJson(res, 429, { ok: false, error: 'Too many requests. Please try again later.' });
  }

  const csrf = validateCsrf(req);
  if (csrf.ok === false) {
    return sendJson(res, 403, { ok: false, error: csrf.error });
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return sendJson(res, 413, { ok: false, error: 'Request is too large.' });
  }

  let input: any;
  try {
    const raw = await readBody(req);
    if (!raw) return sendJson(res, 400, { ok: false, error: 'The request body is empty.' });
    input = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'The request body could not be read.' });
  }

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return sendJson(res, 400, { ok: false, error: 'The request body is invalid.' });
  }

  const postAction = String(input.action || '').trim();
  const ref = String(input.ref || '').trim();

  if (postAction === 'stats') {
    try {
      const now = new Date();
      const todayStart = new Date(now);
      todayStart.setUTCHours(0, 0, 0, 0);
      const todayEnd = new Date(todayStart);
      todayEnd.setUTCDate(todayEnd.getUTCDate() + 1);

      const rowsByStatus = await db
        .select({ status: bookings.status, count: sql<number>`count(*)` })
        .from(bookings)
        .groupBy(bookings.status);

      const [todayRow] = await db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(and(gte(bookings.requestedDate, todayStart), lt(bookings.requestedDate, todayEnd)));

      const [upcomingRow] = await db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(
          and(
            gte(bookings.requestedDate, todayStart),
            or(
              eq(bookings.status, 'pending_approval'),
              eq(bookings.status, 'approved_awaiting_payment'),
            ),
          ),
        );

      const [overdueRow] = await db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(
          and(eq(bookings.status, 'approved_awaiting_payment'), lt(bookings.paymentDeadline, now)),
        );

      const counts: Record<string, number> = {};
      for (const r of rowsByStatus) counts[String(r.status)] = Number((r as any).count ?? 0);
      const [payRow] = await db
        .select({ count: sql<number>`count(*)`, total: sql<number>`coalesce(sum(amount_paid),0)` })
        .from(bookings)
        .where(eq(bookings.paymentStatus, 'paid'));
      const pendingPayRows = await db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(eq(bookings.paymentStatus, 'unpaid'));
      const expiredPayRows = await db
        .select({ count: sql<number>`count(*)` })
        .from(bookings)
        .where(eq(bookings.status, 'expired'));
      return sendJson(res, 200, {
        ok: true,
        stats: {
          total: Object.values(counts).reduce((a, b) => a + b, 0),
          pendingApproval: counts['pending_approval'] || 0,
          awaitingPayment: counts['approved_awaiting_payment'] || 0,
          confirmed: counts['confirmed'] || 0,
          rejected: counts['rejected'] || 0,
          cancelled: counts['cancelled'] || 0,
          expired: counts['expired'] || 0,
          paidNeedsAttention: counts['paid_needs_attention'] || 0,
          today: Number((todayRow as any).count ?? 0),
          upcoming: Number((upcomingRow as any).count ?? 0),
          overduePayments: Number((overdueRow as any).count ?? 0),
          successfulPayments: Number((payRow as any).count ?? 0),
          reservationFeesCollected: Number((payRow as any).total ?? 0),
          pendingPayments: Number((pendingPayRows as any)[0]?.count ?? 0),
          expiredPayments: Number((expiredPayRows as any)[0]?.count ?? 0),
        },
      });
    } catch (e) {
      console.error('[admin/bookings] stats error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to load dashboard stats.' });
    }
  }

  if (postAction === 'list') {
    try {
      const search = String(input.search || '').trim();
      const statusFilter = String(input.status || '').trim();
      const serviceFilter = String(input.service || '').trim();
      const dateFilter = String(input.date || '').trim();
      const page = Math.max(1, Number(input.page || 1) || 1);
      const pageSize = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Number(input.pageSize || DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE),
      );

      const conditions: any[] = [];
      if (search) {
        conditions.push(
          or(
            ilike(bookings.ref, `%${search}%`),
            ilike(bookings.name, `%${search}%`),
            ilike(bookings.email, `%${search}%`),
            ilike(bookings.phone, `%${search}%`),
          ),
        );
      }
      if (statusFilter)
        conditions.push(
          eq(
            bookings.status,
            statusFilter as
              | 'pending_approval'
              | 'needs_info'
              | 'approved_awaiting_payment'
              | 'confirmed'
              | 'rejected'
              | 'cancelled'
              | 'expired'
              | 'paid_needs_attention',
          ),
        );
      if (serviceFilter) conditions.push(eq(bookings.serviceName, serviceFilter));
      if (dateFilter) {
        const startOfDay = new Date(`${dateFilter}T00:00:00`);
        const endOfDay = new Date(startOfDay);
        endOfDay.setDate(endOfDay.getDate() + 1);
        conditions.push(
          and(gte(bookings.requestedDate, startOfDay), lt(bookings.requestedDate, endOfDay)),
        );
      }

      const where = conditions.length ? and(...conditions) : undefined;

      const [rows, countResult] = await Promise.all([
        db
          .select()
          .from(bookings)
          .where(where)
          .orderBy(desc(bookings.createdAt), desc(bookings.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        db
          .select({ count: sql<number>`count(*)` })
          .from(bookings)
          .where(where),
      ]);

      const total = Number((countResult[0] as any).count ?? rows.length);
      return sendJson(res, 200, {
        ok: true,
        rows: rows.map(mapRow),
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    } catch (e) {
      console.error('[admin/bookings] list error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to load bookings.' });
    }
  }

  async function recordAudit(action: string, targetRef: string, details: any) {
    try {
      await db.insert(adminAuditLogs).values({
        actorId: auth.userId!,
        actorEmail: auth.email!,
        action,
        targetType: 'booking',
        targetRef,
        details: details ?? null,
      });
    } catch (e) {
      console.error('[admin/bookings] audit error:', e);
    }
  }

  // Availability actions do not require a booking ref; handle them before the ref check below.
  if (postAction === 'availability-upsert') {
    const date = String(input.date || '').trim();
    const startTime = String(input.startTime || '').trim();
    const endTime = String(input.endTime || '').trim();
    const isOpen = input.isOpen !== false;
    if (!looksLikeDate(date)) {
      return sendJson(res, 400, { ok: false, error: 'A valid date is required.' });
    }
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(startTime)) {
      return sendJson(res, 400, { ok: false, error: 'A valid start time is required.' });
    }
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(endTime)) {
      return sendJson(res, 400, { ok: false, error: 'A valid end time is required.' });
    }
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    try {
      const [existing] = await db
        .select()
        .from(availability)
        .where(
          and(
            gte(availability.date, start),
            lt(availability.date, end),
            eq(availability.startTime, startTime),
            eq(availability.endTime, endTime),
          ),
        )
        .limit(1);
      let result;
      if (existing) {
        [result] = await db
          .update(availability)
          .set({ isOpen })
          .where(eq(availability.id, existing.id))
          .returning();
      } else {
        [result] = await db
          .insert(availability)
          .values({ date: start, startTime, endTime, isOpen })
          .returning();
      }
      return sendJson(res, 200, { ok: true, availability: result });
    } catch (e) {
      console.error('[admin/bookings] availability upsert error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to save availability.' });
    }
  }

  if (postAction === 'availability-delete') {
    const id = String(input.id || '').trim();
    const date = String(input.date || '').trim();
    if (id) {
      try {
        await db.delete(availability).where(eq(availability.id, id));
        return sendJson(res, 200, { ok: true, deleted: id });
      } catch (e) {
        console.error('[admin/bookings] availability delete error:', e);
        return sendJson(res, 500, { ok: false, error: 'Failed to delete availability.' });
      }
    }
    if (date && looksLikeDate(date)) {
      const start = new Date(`${date}T00:00:00Z`);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      try {
        await db
          .delete(availability)
          .where(and(gte(availability.date, start), lt(availability.date, end)));
        return sendJson(res, 200, { ok: true, deletedDate: date });
      } catch (e) {
        console.error('[admin/bookings] availability delete-by-date error:', e);
        return sendJson(res, 500, { ok: false, error: 'Failed to delete availability.' });
      }
    }
    return sendJson(res, 400, { ok: false, error: 'An id or date is required.' });
  }

  if (postAction === 'availability-toggle') {
    const id = String(input.id || '').trim();
    const isOpen = input.isOpen === true;
    if (!id) {
      return sendJson(res, 400, { ok: false, error: 'An id is required.' });
    }
    try {
      const [result] = await db
        .update(availability)
        .set({ isOpen })
        .where(eq(availability.id, id))
        .returning();
      if (!result) {
        return sendJson(res, 404, { ok: false, error: 'Availability slot not found.' });
      }
      return sendJson(res, 200, { ok: true, availability: result });
    } catch (e) {
      console.error('[admin/bookings] availability toggle error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to toggle availability.' });
    }
  }

  if (!ref) {
    return sendJson(res, 400, { ok: false, error: 'Missing booking reference.' });
  }

  const [row] = await db.select().from(bookings).where(eq(bookings.ref, ref)).limit(1);
  if (!row) {
    return sendJson(res, 404, { ok: false, error: 'Booking not found.' });
  }

  if (postAction === 'approve') {
    try {
      // Already approved - return pay link if available
      if (row.status === BOOKING_STATUS.approved_awaiting_payment) {
        const payLink = getPaymentLink(req, row);
        if (!payLink) {
          console.error('[admin/bookings] approved booking is missing payment link details:', {
            bookingRef: row.ref,
          });
          return sendJson(res, 500, {
            ok: false,
            error: 'The payment link could not be prepared. Please contact the studio.',
          });
        }
        return sendJson(res, 200, { ok: true, booking: mapRow(row), status: row.status, payLink });
      }

      // Only pending_approval or temporarily_reserved can be approved
      if (
        row.status !== BOOKING_STATUS.pending_approval &&
        row.status !== BOOKING_STATUS.temporarily_reserved
      ) {
        return sendJson(res, 400, {
          ok: false,
          error: `Cannot approve booking with status: ${row.status}`,
        });
      }

      const payToken = row.payToken || crypto.randomUUID();
      const now = new Date();
      const conflict = await db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.requestedDate, row.requestedDate),
            eq(bookings.requestedTime, row.requestedTime),
            or(
              eq(bookings.status, BOOKING_STATUS.confirmed),
              eq(bookings.status, BOOKING_STATUS.approved_awaiting_payment),
              eq(bookings.status, BOOKING_STATUS.paid_needs_attention),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
            sql`${bookings.id} <> ${row.id}`,
          ),
        )
        .limit(1);
      if (conflict.length) {
        return sendJson(res, 409, {
          ok: false,
          error: 'That slot is already taken by another booking.',
        });
      }
      const [updated] = await db
        .update(bookings)
        .set({
          status: BOOKING_STATUS.approved_awaiting_payment,
          approvedSlotDate: row.requestedDate,
          approvedSlotTime: row.requestedTime,
          paymentDeadline: new Date(now.getTime() + 30 * 60 * 1000),
          payToken,
          updatedAt: now,
        })
        .where(
          and(
            eq(bookings.id, row.id),
            or(
              eq(bookings.status, BOOKING_STATUS.pending_approval),
              eq(bookings.status, BOOKING_STATUS.temporarily_reserved),
            ),
          ),
        )
        .returning();
      if (!updated) return sendJson(res, 409, { ok: false, error: 'Status changed concurrently.' });
      const target = updated || row;
      const payLink = getPaymentLink(req, target);
      if (!payLink) {
        console.error('[admin/bookings] approved booking is missing payment link details:', {
          bookingRef: target.ref,
        });
        return sendJson(res, 500, {
          ok: false,
          error:
            'Booking was approved, but its payment link could not be prepared. Please contact the studio.',
        });
      }
      let smsResult: Awaited<ReturnType<typeof sendSms>> = {
        status: 'failed',
        error: 'notification_not_attempted',
      };
      try {
        const studioPhone = (process.env.STUDIO_PHONE || '').trim();
        const msg = templates.approvedAwaitingPayment({
          firstName: target.name || row.name,
          service: target.serviceName,
          date: target.approvedSlotDate
            ? new Date(target.approvedSlotDate).toISOString().slice(0, 10)
            : row.requestedDate
              ? new Date(row.requestedDate).toISOString().slice(0, 10)
              : '',
          time: target.approvedSlotTime || row.requestedTime || '',
          price: target.servicePriceGhs || row.servicePriceGhs || 0,
          fee: 100,
          payLink: payLink || '',
          deadline: target.paymentDeadline ? new Date(target.paymentDeadline).toISOString() : '',
          studioPhone,
        });
        smsResult = await sendSms(target.phone, msg, {
          bookingId: target.id || row.id,
          event: 'approved_awaiting_payment',
        });
      } catch (e) {
        console.error('[admin/bookings] sms error:', e);
      }
      await recordAudit('approve', target.ref, { previousStatus: row.status, payLink });
      return sendJson(res, 200, {
        ok: true,
        booking: mapRow(target),
        status: target.status || 'approved_awaiting_payment',
        payLink,
        notificationSent: smsResult.status === 'sent',
        notificationStatus: smsResult.status,
        notificationError: smsResult.error,
      });
    } catch (e) {
      console.error('[admin/bookings] approve error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to approve booking.' });
    }
  }

  if (postAction === 'reject') {
    try {
      if (
        row.status === 'confirmed' ||
        row.status === 'cancelled' ||
        row.status === 'expired' ||
        row.status === 'rejected'
      ) {
        return sendJson(res, 400, { ok: false, error: 'Invalid status transition.' });
      }
      const now = new Date();
      const [updated] = await db
        .update(bookings)
        .set({ status: 'rejected', updatedAt: now })
        .where(and(eq(bookings.id, row.id), eq(bookings.status, row.status)))
        .returning();
      if (!updated) return sendJson(res, 409, { ok: false, error: 'Status changed concurrently.' });
      const target = updated || row;
      let smsResult: Awaited<ReturnType<typeof sendSms>> = {
        status: 'failed',
        error: 'notification_not_attempted',
      };
      try {
        const studioPhone = (process.env.STUDIO_PHONE || '').trim();
        const msg = templates.rejected({
          ref: target.ref,
          reason: 'Booking could not be confirmed.',
          studioPhone,
        });
        smsResult = await sendSms(target.phone, msg, {
          bookingId: target.id || row.id,
          event: 'rejected',
        });
      } catch (e) {
        console.error('[admin/bookings] reject error:', e);
      }
      await recordAudit('reject', target.ref, { previousStatus: row.status });
      return sendJson(res, 200, {
        ok: true,
        booking: mapRow(target),
        status: target.status || 'rejected',
        notificationSent: smsResult.status === 'sent',
        notificationStatus: smsResult.status,
        notificationError: smsResult.error,
      });
    } catch (e) {
      console.error('[admin/bookings] reject error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to reject booking.' });
    }
  }

  if (postAction === 'cancel') {
    try {
      if (
        row.status === 'confirmed' ||
        row.status === 'cancelled' ||
        row.status === 'expired' ||
        row.status === 'rejected'
      ) {
        return sendJson(res, 400, { ok: false, error: 'Invalid status transition.' });
      }
      const now = new Date();
      const [updated] = await db
        .update(bookings)
        .set({ status: 'cancelled', updatedAt: now })
        .where(and(eq(bookings.id, row.id), eq(bookings.status, row.status)))
        .returning();
      if (!updated) return sendJson(res, 409, { ok: false, error: 'Status changed concurrently.' });
      const target = updated || row;
      let smsResult: Awaited<ReturnType<typeof sendSms>> = {
        status: 'failed',
        error: 'notification_not_attempted',
      };
      try {
        const studioPhone = (process.env.STUDIO_PHONE || '').trim();
        const msg = templates.cancelled({ service: target.serviceName, studioPhone });
        smsResult = await sendSms(target.phone, msg, {
          bookingId: target.id || row.id,
          event: 'cancelled',
        });
      } catch (e) {
        console.error('[admin/bookings] sms error:', e);
      }
      await recordAudit('cancel', target.ref, { previousStatus: row.status });
      return sendJson(res, 200, {
        ok: true,
        booking: mapRow(target),
        status: target.status || 'cancelled',
        notificationSent: smsResult.status === 'sent',
        notificationStatus: smsResult.status,
        notificationError: smsResult.error,
      });
    } catch (e) {
      console.error('[admin/bookings] cancel error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to cancel booking.' });
    }
  }

  if (postAction === 'resend-sms') {
    try {
      const studioPhone = (process.env.STUDIO_PHONE || '').trim();
      let smsResult: Awaited<ReturnType<typeof sendSms>> = {
        status: 'failed',
        error: 'unsupported_status',
      };
      const target = row;

      switch (target.status) {
        case 'pending_approval': {
          const msg = templates.requestReceived({
            firstName: target.name || '',
            service: target.serviceName || '',
            ref: target.ref,
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'request_received_customer',
          });
          break;
        }
        case 'approved_awaiting_payment': {
          const payLink = getPaymentLink(req, target);
          if (!payLink) {
            return sendJson(res, 500, {
              ok: false,
              error: 'The payment link could not be prepared. Please contact the studio.',
            });
          }
          const msg = templates.approvedAwaitingPayment({
            firstName: target.name || '',
            service: target.serviceName || '',
            date: target.approvedSlotDate
              ? new Date(target.approvedSlotDate).toISOString().slice(0, 10)
              : row.requestedDate
                ? new Date(row.requestedDate).toISOString().slice(0, 10)
                : '',
            time: target.approvedSlotTime || row.requestedTime || '',
            price: target.servicePriceGhs || row.servicePriceGhs || 0,
            fee: 100,
            payLink,
            deadline: target.paymentDeadline ? new Date(target.paymentDeadline).toISOString() : '',
            studioPhone,
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'approved_awaiting_payment',
          });
          break;
        }
        case 'confirmed': {
          const msg = templates.confirmedAfterPayment({
            service: target.serviceName || '',
            date: target.approvedSlotDate
              ? new Date(target.approvedSlotDate).toISOString().slice(0, 10)
              : '',
            time: target.approvedSlotTime || '',
            balance: Number(target.balanceDue ?? 0),
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'confirmed_after_payment',
          });
          break;
        }
        case 'rejected': {
          const msg = templates.rejected({
            ref: target.ref,
            reason: 'Booking could not be confirmed.',
            studioPhone,
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'rejected',
          });
          break;
        }
        case 'cancelled': {
          const msg = templates.cancelled({
            service: target.serviceName || '',
            studioPhone,
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'cancelled',
          });
          break;
        }
        case 'expired': {
          const msg = templates.expired({
            ref: target.ref,
            studioPhone,
          });
          smsResult = await sendSms(target.phone, msg, {
            bookingId: target.id,
            event: 'expired',
          });
          break;
        }
        default:
          return sendJson(res, 400, {
            ok: false,
            error: `Cannot resend SMS for status: ${target.status}`,
          });
      }

      await recordAudit('resend-sms', target.ref, {
        previousStatus: row.status,
        smsStatus: smsResult.status,
      });
      return sendJson(res, 200, {
        ok: true,
        booking: mapRow(target),
        status: target.status,
        notificationSent: smsResult.status === 'sent',
        notificationStatus: smsResult.status,
        notificationError: smsResult.error,
      });
    } catch (e) {
      console.error('[admin/bookings] resend-sms error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to resend SMS.' });
    }
  }

  if (postAction === 'update-notes') {
    try {
      const notes = String(input.notes || '');
      const [updated] = await db
        .update(bookings)
        .set({ internalNotes: notes || null, updatedAt: new Date() })
        .where(eq(bookings.id, row.id))
        .returning();
      const target = updated || row;
      await recordAudit('update-notes', target.ref, {
        previousNotes: row.internalNotes || null,
        newNotes: target.internalNotes || null,
      });
      return sendJson(res, 200, { ok: true, booking: mapRow(target) });
    } catch (e) {
      console.error('[admin/bookings] update-notes error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to save notes.' });
    }
  }

  return sendJson(res, 400, { ok: false, error: 'Invalid action.' });
}
