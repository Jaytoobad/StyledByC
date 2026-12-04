/**
 * StyledByC — Admin availability API
 *
 * GET /api/admin/availability?date=YYYY-MM-DD&from=YYYY-MM-DD&to=YYYY-MM-DD
 *   List availability rows. Optional date/range filters.
 *
 * POST /api/admin/availability
 *   Body: { action: 'upsert'|'delete'|'toggle', ... }
 *   upsert: { date, startTime, endTime, isOpen? }
 *   delete: { id? } or { date? }
 *   toggle: { id, isOpen }
 *
 * Authorized by HttpOnly admin_session cookie. CSRF on state-changing requests.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { and, eq, gte, lt } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import { availability } from '../../src/db/schema.js';
import { authorize, validateCsrf } from '../_lib/admin-auth.js';
import { checkRateLimit } from '../_lib/rate-limit.js';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 1024 * 1024) {
        reject(new Error('too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function looksLikeDate(s: string | null): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
}

function startOfDay(dateStr: string): Date {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const method = (req.method || 'GET').toUpperCase();
  const url = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`);

  const auth = await authorize(req);
  if (!auth.authorized || !auth.userId || !auth.email) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
  }

  const userId = auth.userId as string;
  const rl = await checkRateLimit(`user:${userId}:admin-availability`, 60, {
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter || 60));
    return sendJson(res, 429, { ok: false, error: 'Too many requests. Please try again later.' });
  }

  // GET — list availability rows
  if (method === 'GET') {
    const date = url.searchParams.get('date');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');

    const conditions: any[] = [];
    if (date && looksLikeDate(date)) {
      const start = startOfDay(date);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      conditions.push(and(gte(availability.date, start), lt(availability.date, end)));
    } else if (from && looksLikeDate(from) && to && looksLikeDate(to)) {
      conditions.push(
        and(gte(availability.date, startOfDay(from)), lt(availability.date, startOfDay(to))),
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
      console.error('[admin/availability] list error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to list availability.' });
    }
  }

  if (method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }

  const csrf = validateCsrf(req);
  if (csrf.ok === false) {
    return sendJson(res, 403, { ok: false, error: csrf.error });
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

  const action = String(input.action || '').trim();

  if (action === 'upsert') {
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

    const start = startOfDay(date);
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
          .values({
            date: start,
            startTime,
            endTime,
            isOpen,
          })
          .returning();
      }
      return sendJson(res, 200, { ok: true, availability: result });
    } catch (e) {
      console.error('[admin/availability] upsert error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to save availability.' });
    }
  }

  if (action === 'delete') {
    const id = String(input.id || '').trim();
    const date = String(input.date || '').trim();

    if (id) {
      try {
        await db.delete(availability).where(eq(availability.id, id));
        return sendJson(res, 200, { ok: true, deleted: id });
      } catch (e) {
        console.error('[admin/availability] delete error:', e);
        return sendJson(res, 500, { ok: false, error: 'Failed to delete availability.' });
      }
    }

    if (date && looksLikeDate(date)) {
      const start = startOfDay(date);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      try {
        await db
          .delete(availability)
          .where(and(gte(availability.date, start), lt(availability.date, end)));
        return sendJson(res, 200, { ok: true, deletedDate: date });
      } catch (e) {
        console.error('[admin/availability] delete-by-date error:', e);
        return sendJson(res, 500, { ok: false, error: 'Failed to delete availability.' });
      }
    }

    return sendJson(res, 400, { ok: false, error: 'An id or date is required.' });
  }

  if (action === 'toggle') {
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
      console.error('[admin/availability] toggle error:', e);
      return sendJson(res, 500, { ok: false, error: 'Failed to toggle availability.' });
    }
  }

  return sendJson(res, 400, { ok: false, error: 'Unknown action.' });
}
