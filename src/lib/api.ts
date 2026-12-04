import { processImage } from './image.js';

/**
 * StyledByC booking API client.
 *
 * The browser submits bookings to the same-origin /api/bookings route (Vercel
 * serverless function). That route validates and records the booking itself
 * (Neon + Vercel Blob); no upstream URL is needed from the frontend.
 *
 * Admin endpoints use HttpOnly cookie-based authentication. fetch calls use
 * `credentials: 'include'` so the `admin_session` cookie is sent automatically.
 * State-changing requests also include the `X-XSRF-TOKEN` header (double-submit
 * CSRF pattern) read from the `XSRF-TOKEN` cookie.
 */

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(
    new RegExp('(?:^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=\\s*([^;]*)'),
  );
  return match ? match[1] : null;
}

function jsonHeaders(): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const xsrf = getCookie('XSRF-TOKEN');
  if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
  return headers;
}

function logApiResponseError(error: unknown): void {
  console.error('[api] response handling failed:', error);
}

export type BookingResponse = {
  ok: boolean;
  message?: string;
  ownerNotificationStatus?: 'sent' | 'stubbed' | 'failed' | 'unknown' | 'skipped';
  customerNotificationStatus?: 'sent' | 'stubbed' | 'failed' | 'unknown' | 'skipped';
  booking?: {
    ref: string;
    status: string;
    service: string;
    price: number;
    date: string;
    time: string;
    payToken?: string;
    clientType?: string;
  };
  error?: string;
};

export type BookingPayload = {
  serviceId: string;
  date: string;
  time: string;
  name: string;
  email: string;
  phone: string;
  note?: string;
  paymentOption?: string;
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus?: string;
  clientType?: string;
};

export async function submitBooking(payload: BookingPayload): Promise<BookingResponse> {
  const url = '/api/bookings';

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, error: 'Network error. Please check your connection and try again.' };
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }

  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }

  const body = data as {
    ok?: unknown;
    booking?: unknown;
    error?: unknown;
    message?: unknown;
    ownerNotificationStatus?: unknown;
    customerNotificationStatus?: unknown;
  };
  if (body.ok === true && body.booking && typeof body.booking === 'object') {
    const booking = body.booking as Record<string, unknown>;
    if (typeof booking.price !== 'number' || typeof booking.service !== 'string') {
      return { ok: false, error: 'The server returned incomplete booking details.' };
    }
    return {
      ok: true,
      booking: booking as BookingResponse['booking'],
      message: typeof body.message === 'string' ? body.message : undefined,
      ownerNotificationStatus:
        body.ownerNotificationStatus === 'sent' ||
        body.ownerNotificationStatus === 'stubbed' ||
        body.ownerNotificationStatus === 'failed' ||
        body.ownerNotificationStatus === 'unknown'
          ? body.ownerNotificationStatus
          : undefined,
      customerNotificationStatus:
        body.customerNotificationStatus === 'sent' ||
        body.customerNotificationStatus === 'stubbed' ||
        body.customerNotificationStatus === 'failed' ||
        body.customerNotificationStatus === 'unknown'
          ? body.customerNotificationStatus
          : undefined,
    };
  }

  return {
    ok: false,
    error: typeof body.error === 'string' ? body.error : 'Your request could not be submitted.',
  };
}

export type AdminBooking = {
  ref: string;
  createdAt?: string;
  name: string;
  email: string;
  phone: string;
  clientType?: string;
  service: string;
  date: string;
  time: string;
  price: number | null;
  paymentOption?: string;
  amountPaid?: number | null;
  balanceDue?: number | null;
  paymentReference?: string;
  paymentStatus?: string;
  paidAt?: string;
  status: string;
  ownerNote?: string;
  internalNotes?: string;
};

export type AdminListResponse = {
  ok: boolean;
  headers?: string[];
  rows?: AdminBooking[];
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  error?: string;
};

export type AdminActionResponse = {
  ok: boolean;
  booking?: AdminBooking;
  status?: string;
  payLink?: string;
  notificationSent?: boolean;
  notificationStatus?: 'sent' | 'stubbed' | 'failed' | 'unknown';
  duplicate?: boolean;
  notificationError?: string;
  error?: string;
};

export type AdminBookingDetailsResponse = {
  ok: boolean;
  booking?: AdminBooking & {
    id: string;
    questionnaire?: unknown;
  };
  photos?: Array<{ id: string; position: number; mimeType: string }>;
  error?: string;
};

export async function adminGetBookingDetails(ref: string): Promise<AdminBookingDetailsResponse> {
  try {
    const response = await fetch(
      `/api/admin/bookings?action=details&ref=${encodeURIComponent(ref)}`,
      {
        credentials: 'include',
      },
    );
    const data = await response.json();
    if (data && typeof data === 'object') return data as AdminBookingDetailsResponse;
  } catch {
    return { ok: false, error: 'Could not load booking details.' };
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminSaveBookingNotes(
  ref: string,
  notes: string,
): Promise<AdminActionResponse> {
  try {
    const response = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'update-notes', ref, notes }),
    });
    const data = await response.json();
    if (data && typeof data === 'object') return data as AdminActionResponse;
  } catch {
    return { ok: false, error: 'Could not save booking notes.' };
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminResendSms(ref: string): Promise<AdminActionResponse> {
  try {
    const response = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'resend-sms', ref }),
    });
    const data = await response.json();
    if (data && typeof data === 'object') return data as AdminActionResponse;
  } catch {
    return { ok: false, error: 'Could not resend SMS.' };
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminListBookings(): Promise<AdminListResponse> {
  const pageSize = 100;
  const fetchPage = async (page: number): Promise<AdminListResponse> => {
    let response: Response;
    try {
      response = await fetch('/api/admin/bookings', {
        method: 'POST',
        credentials: 'include',
        headers: jsonHeaders(),
        body: JSON.stringify({ action: 'list', page, pageSize }),
      });
    } catch {
      return { ok: false, error: 'Network error.' };
    }

    try {
      const data: unknown = await response.json();
      if (data && typeof data === 'object' && 'ok' in data) {
        const result = data as AdminListResponse;
        if (response.ok && result.ok) return result;
        return { ok: false, error: result.error || 'Failed to load bookings.' };
      }
    } catch (error) {
      logApiResponseError(error);
    }
    return { ok: false, error: 'Unexpected response.' };
  };

  const firstPage = await fetchPage(1);
  if (!firstPage.ok) return firstPage;

  const totalPages = Math.max(1, Number(firstPage.totalPages) || 1);
  const rows = [...(firstPage.rows || [])];
  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchPage(page);
    if (!nextPage.ok) return nextPage;
    rows.push(...(nextPage.rows || []));
  }
  return { ...firstPage, rows };
}

export async function adminApproveBooking(ref: string): Promise<AdminActionResponse> {
  const url = '/api/admin/bookings';
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'approve', ref }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') {
      return data as AdminActionResponse;
    }
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminRejectBooking(ref: string): Promise<AdminActionResponse> {
  const url = '/api/admin/bookings';
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'reject', ref }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') {
      return data as AdminActionResponse;
    }
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminCancelBooking(ref: string): Promise<AdminActionResponse> {
  const url = '/api/admin/bookings';
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'cancel', ref }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') {
      return data as AdminActionResponse;
    }
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminLogin(
  email: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  let res: Response;
  try {
    res = await fetch('/api/admin/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (res.ok && data && typeof data === 'object' && (data as any).ok === true) {
      return { ok: true };
    }
    return {
      ok: false,
      error:
        data && typeof data === 'object' && typeof (data as any).error === 'string'
          ? (data as any).error
          : 'Login failed.',
    };
  } catch {
    return { ok: false, error: 'Unexpected response.' };
  }
}

export async function adminLogout(): Promise<{ ok: boolean; error?: string }> {
  let res: Response;
  try {
    res = await fetch('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (res.ok && data && typeof data === 'object' && (data as any).ok === true) {
      return { ok: true };
    }
    return { ok: false, error: 'Logout failed.' };
  } catch {
    return { ok: false, error: 'Unexpected response.' };
  }
}

export async function adminMe(): Promise<{
  ok: boolean;
  user?: { id: string; email: string };
  error?: string;
}> {
  let res: Response;
  try {
    res = await fetch('/api/admin/auth/me', {
      method: 'GET',
      credentials: 'include',
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (res.ok && data && typeof data === 'object' && (data as any).ok === true) {
      return { ok: true, user: data.user };
    }
    return {
      ok: false,
      error:
        data && typeof data === 'object' && typeof (data as any).error === 'string'
          ? (data as any).error
          : 'Session check failed.',
    };
  } catch {
    return { ok: false, error: 'Unexpected response.' };
  }
}

export type AdminApproveResponse = {
  ok: boolean;
  booking?: AdminBooking;
  payLink?: string;
  deadline?: string;
  error?: string;
};

export type PaymentVerifyPayload = { reference: string; bookingRef?: string };

export type PaymentVerifyResponse = {
  ok: boolean;
  booking?: {
    ref: string;
    status: string;
    paymentStatus: string;
    amountPaid: number;
    balanceDue: number;
    service: string;
    date: string;
    time: string;
    price: number;
  };
  error?: string;
};

export async function verifyPayment(payload: PaymentVerifyPayload): Promise<PaymentVerifyResponse> {
  const url = '/api/pay/verify';
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, error: 'Network error. Please check your connection and try again.' };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }
  const body = data as { ok?: unknown; booking?: unknown; error?: unknown };
  if (body.ok === true && body.booking && typeof body.booking === 'object') {
    return { ok: true, booking: body.booking as PaymentVerifyResponse['booking'] };
  }
  return {
    ok: false,
    error: typeof body.error === 'string' ? body.error : 'Payment verification failed.',
  };
}

export type PayPageBooking = {
  ok: boolean;
  valid?: boolean;
  booking?: {
    ref: string;
    status: string;
    service: string;
    approvedSlotDate: string;
    approvedSlotTime: string;
    price: number;
    fee: number;
    amountPaid: number;
    balanceDue: number;
    paymentDeadline: string;
    paymentReference: string;
    paymentStatus: string;
    paidAt?: string;
    email: string;
    name: string;
  };
  error?: string;
};

export async function getPayPage(ref: string, token: string): Promise<PayPageBooking> {
  const url = `/api/pay/${encodeURIComponent(ref)}?t=${encodeURIComponent(token)}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }
  if (!data || typeof data !== 'object')
    return { ok: false, error: 'The server returned an unexpected response.' };
  return data as PayPageBooking;
}

export async function adminApproveBookingPay(ref: string): Promise<AdminApproveResponse> {
  const url = '/api/admin/pay-approve';
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'approve', ref }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, error: 'The server returned an unexpected response.' };
  }
  if (!data || typeof data !== 'object')
    return { ok: false, error: 'The server returned an unexpected response.' };
  return data as AdminApproveResponse;
}

export type ServiceRow = {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: number;
  photoRequired: boolean;
  tintGuideRequired: boolean;
  image: string;
  gallery: string[];
  active: boolean;
  sortOrder: number;
  updatedAt?: string;
};

export type ServiceUpsertInput = {
  action?: 'upsert' | 'delete';
  id?: string;
  name?: string;
  category?: string;
  description?: string;
  price?: number;
  duration?: number;
  photoRequired?: boolean;
  tintGuideRequired?: boolean;
  image?: string;
  gallery?: string[];
  active?: boolean;
  sortOrder?: number;
};

export type ServiceListResponse = { ok: boolean; services?: ServiceRow[]; error?: string };
export type ServiceUpsertResponse = { ok: boolean; service?: ServiceRow; error?: string };

export async function adminListServices(): Promise<ServiceListResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/services', {
      method: 'GET',
      credentials: 'include',
      headers: jsonHeaders(),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as ServiceListResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminUpsertService(
  input: ServiceUpsertInput,
): Promise<ServiceUpsertResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/services', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as ServiceUpsertResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminDeleteService(id: string): Promise<ServiceUpsertResponse> {
  return adminUpsertService({ action: 'delete', id });
}

export type ServiceToggleResponse = { ok: boolean; service?: ServiceRow; error?: string };

export async function adminToggleServiceActive(
  id: string,
  active: boolean,
): Promise<ServiceToggleResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/services', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: active ? 'activate' : 'deactivate', id }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as ServiceToggleResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export type SiteImageRow = {
  id: string;
  slotKey: string;
  blobUrl: string;
  mimeType?: string;
  altText?: string | null;
  position?: number;
};

export type SiteImagesResponse = { ok: boolean; images?: SiteImageRow[]; error?: string };

export async function adminListSiteImages(): Promise<SiteImagesResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/site-images', { method: 'GET', credentials: 'include' });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as SiteImagesResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminUploadSiteImage(
  slotKey: string,
  file: File,
): Promise<{ ok: boolean; image?: SiteImageRow; error?: string }> {
  let processed: Awaited<ReturnType<typeof processImage>>;
  try {
    processed = await processImage(file);
  } catch (error) {
    console.error('[api] site image processing failed:', error);
    return { ok: false, error: 'Could not process the selected image.' };
  }
  let res: Response;
  try {
    res = await fetch('/api/admin/site-images', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({
        action: 'replace',
        slotKey,
        dataBase64: processed.dataBase64,
        mimeType: processed.mimeType,
        altText: null,
      }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object')
      return data as { ok: boolean; image?: SiteImageRow; error?: string };
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminAddSiteImage(
  slotKey: string,
  file: File,
  position?: number,
): Promise<{ ok: boolean; image?: SiteImageRow; error?: string }> {
  let processed: Awaited<ReturnType<typeof processImage>>;
  try {
    processed = await processImage(file);
  } catch (error) {
    console.error('[api] site image processing failed:', error);
    return { ok: false, error: 'Could not process the selected image.' };
  }
  let res: Response;
  try {
    res = await fetch('/api/admin/site-images', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({
        action: 'add',
        slotKey,
        dataBase64: processed.dataBase64,
        mimeType: processed.mimeType,
        altText: null,
        position: position ?? 0,
      }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object')
      return data as { ok: boolean; image?: SiteImageRow; error?: string };
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminDeleteSiteImage(
  slotKey: string,
): Promise<{ ok: boolean; error?: string }> {
  let res: Response;
  try {
    res = await fetch('/api/admin/site-images', {
      method: 'DELETE',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ slotKey }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as { ok: boolean; error?: string };
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminUploadServiceImage(
  file: File,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  let processed: Awaited<ReturnType<typeof processImage>>;
  try {
    processed = await processImage(file);
  } catch (error) {
    console.error('[api] service image processing failed:', error);
    return { ok: false, error: 'Could not process the selected image.' };
  }
  let res: Response;
  try {
    res = await fetch('/api/admin/services', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({
        action: 'upload-image',
        dataBase64: processed.dataBase64,
        mimeType: processed.mimeType,
      }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object')
      return data as { ok: boolean; url?: string; error?: string };
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export type AdminStats = {
  ok: boolean;
  stats?: {
    total: number;
    pendingApproval: number;
    awaitingPayment: number;
    confirmed: number;
    rejected: number;
    cancelled: number;
    expired: number;
    paidNeedsAttention: number;
    today: number;
    upcoming: number;
    overduePayments: number;
    successfulPayments: number;
    reservationFeesCollected: number;
    pendingPayments: number;
    expiredPayments: number;
  };
  error?: string;
};

export async function adminGetStats(range: string = 'all'): Promise<AdminStats> {
  let res: Response;
  try {
    res = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'stats', range }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as AdminStats;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export type AvailabilityRow = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  isOpen: boolean;
};

export type AvailabilityListResponse = {
  ok: boolean;
  availability?: AvailabilityRow[];
  error?: string;
};

export type AvailabilityUpsertResponse = {
  ok: boolean;
  availability?: AvailabilityRow;
  error?: string;
};

export async function adminListAvailability(date?: string): Promise<AvailabilityListResponse> {
  let url = '/api/admin/bookings?action=availability-list';
  if (date) url += `&date=${encodeURIComponent(date)}`;
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', credentials: 'include' });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as AvailabilityListResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminUpsertAvailability(input: {
  date: string;
  startTime: string;
  endTime: string;
  isOpen?: boolean;
}): Promise<AvailabilityUpsertResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'availability-upsert', ...input }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as AvailabilityUpsertResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminDeleteAvailability(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  let res: Response;
  try {
    res = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'availability-delete', id }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as { ok: boolean; error?: string };
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}

export async function adminToggleAvailability(
  id: string,
  isOpen: boolean,
): Promise<AvailabilityUpsertResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/bookings', {
      method: 'POST',
      credentials: 'include',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'availability-toggle', id, isOpen }),
    });
  } catch {
    return { ok: false, error: 'Network error.' };
  }
  try {
    const data = await res.json();
    if (data && typeof data === 'object') return data as AvailabilityUpsertResponse;
  } catch (error) {
    logApiResponseError(error);
  }
  return { ok: false, error: 'Unexpected response.' };
}
