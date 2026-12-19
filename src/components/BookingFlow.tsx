import { useMemo, useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Loader2, Mail } from 'lucide-react';
import { business, isWhatsAppOnlyService, services as configServices } from '../config';
import { SectionHeading } from './SectionHeading';
import { submitBooking } from '../lib/api';
import { money, dateLabel, timeLabel } from '../lib/money';
import { createWhatsAppUrl } from '../lib/whatsapp';
import {
  BROW_QUESTIONNAIRE_ITEMS,
  BROW_QUESTIONNAIRE_MAX_LENGTH,
  POLICY_VERSION,
  RESERVATION_FEE_GHS,
  PAYMENT_WINDOW_MINUTES,
  AVAILABILITY_FALLBACK,
} from '../config/booking';
import { isAllowedBookingTime } from '../lib/booking-slots';
import { startOfDayUTC, addDaysUTC } from '../lib/timezone';
import { PhotoCapture, type StoredPhoto } from './PhotoCapture';
import { processImage, MAX_PAYLOAD_BYTES } from '../lib/image';

type Service = {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  duration: number;
  photoRequired?: boolean;
  tintGuideRequired?: boolean;
  image: string;
  gallery: string[];
  active?: boolean;
};

const KEY = 'styledbyc-demo-availability-cache';

type LocalBooking = {
  ref: string;
  name: string;
  email: string;
  phone: string;
  serviceId: string;
  date: string;
  time: string;
  fee: number;
  status: string;
  photo?: string;
  paymentOption?: string;
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus?: string;
  payToken?: string;
  clientType?: string;
};

const getBookings = (): LocalBooking[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch (error) {
    console.error('[bookings] local availability cache read failed:', error);
    return [];
  }
};

const PHOTO_SLOTS = [
  {
    id: 1,
    label: 'Photo 1',
    required: true,
    caption:
      'Close-up, facing the camera straight on. Both brows fully visible, no makeup, good light.',
  },
  {
    id: 2,
    label: 'Photo 2',
    required: true,
    caption: 'Close-up from a slight angle so we can see brow shape and skin.',
  },
] as const;

// Stable step IDs. New clients include Questionnaire and Photos; returning clients skip both.
const STEP_SERVICE = 1;
const STEP_VERIFY_RETURNING = 2;
const STEP_WELCOME_BACK = 3;
const STEP_QUESTIONNAIRE = 4;
const STEP_PHOTOS = 5;
const STEP_DATETIME = 6;
const STEP_DETAILS = 7;
const STEP_REVIEW = 8;
const STEP_PAYMENT_WAITING = 9;

const STEP_LABELS: Record<number, string> = {
  [STEP_SERVICE]: 'Service',
  [STEP_VERIFY_RETURNING]: 'Verify returning client',
  [STEP_WELCOME_BACK]: 'Welcome back',
  [STEP_QUESTIONNAIRE]: 'Questionnaire',
  [STEP_PHOTOS]: 'Brow photos',
  [STEP_DATETIME]: 'Date & time',
  [STEP_DETAILS]: 'Your details',
  [STEP_REVIEW]: 'Review & send',
  [STEP_PAYMENT_WAITING]: 'Payment & checkout',
};

export function BookingFlow() {
  const { serviceId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const location = useLocation();
  const pathname = location.pathname;
  const pathClientType = pathname.includes('/book/returning')
    ? 'returning'
    : pathname.includes('/book/guest')
      ? 'guest'
      : 'new';
  const clientType = (searchParams.get('clientType') || pathClientType) as
    'new' | 'returning' | 'guest';
  const isNewClient = clientType === 'new';

  const [serviceList, setServiceList] = useState<Service[]>([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [serviceError, setServiceError] = useState('');
  const [service, setService] = useState<Service>(
    configServices.length > 0
      ? configServices[0]
      : {
          id: '',
          name: '',
          category: 'Brows',
          description: '',
          price: 0,
          duration: 30,
          image: '',
          gallery: [],
        },
  );
  const [step, setStep] = useState(STEP_SERVICE);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [photos, setPhotos] = useState<StoredPhoto[]>([]);
  const [photosConsent, setPhotosConsent] = useState(false);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');
  const [submissionNotice, setSubmissionNotice] = useState('');
  const [smsNotice, setSmsNotice] = useState<string | null>(null);
  const [done, setDone] = useState<LocalBooking | null>(null);

  const [questionnaireConditions, setQuestionnaireConditions] = useState<string[]>([]);
  const [questionnaireNoneApply, setQuestionnaireNoneApply] = useState(false);
  const [questionnaireExtra, setQuestionnaireExtra] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);

  // Returning client verification state
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [previousBooking, setPreviousBooking] = useState<{
    ref: string;
    service: string;
    status: string;
    bookedAt: string;
  } | null>(null);

  const isGuest = clientType === 'guest';
  const needsQuestionnaire = (isNewClient || isGuest) && !isWhatsAppOnlyService(service.id);
  const showPhotos = isNewClient && needsQuestionnaire;

  const stepOrder = useMemo<number[]>(() => {
    const order: number[] = [STEP_SERVICE];
    if (isNewClient) {
      if (needsQuestionnaire) order.push(STEP_QUESTIONNAIRE);
      if (showPhotos) order.push(STEP_PHOTOS);
      order.push(STEP_DATETIME, STEP_DETAILS, STEP_REVIEW);
    } else if (isGuest) {
      if (needsQuestionnaire) order.push(STEP_QUESTIONNAIRE);
      order.push(STEP_DATETIME, STEP_DETAILS, STEP_PAYMENT_WAITING);
    } else {
      order.push(STEP_VERIFY_RETURNING, STEP_WELCOME_BACK, STEP_DATETIME, STEP_PAYMENT_WAITING);
    }
    return order;
  }, [isNewClient, isGuest, needsQuestionnaire, showPhotos]);

  const currentStepIndex = stepOrder.indexOf(step);
  const isReviewStep = step === STEP_REVIEW;
  const showBack = currentStepIndex > 0;

  useEffect(() => {
    let cancelled = false;
    fetch('/api/services')
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data || !Array.isArray(data.services)) {
          throw new Error(
            typeof data?.error === 'string' ? data.error : 'Could not load services.',
          );
        }
        return data.services as Service[];
      })
      .then((rows) => {
        if (cancelled) return;
        if (!rows.length) {
          setServiceError('No services are available right now. Please contact the studio.');
          return;
        }
        const requestedId = serviceId || searchParams.get('service');
        const isClientTypeRoute = ['new', 'returning', 'guest'].includes(String(requestedId));
        const selected = rows.find((item) => item.id === requestedId);
        if (requestedId && !selected && !isClientTypeRoute) {
          setServiceList(rows);
          setServiceError('That service is no longer available. Please choose another service.');
          return;
        }
        setServiceList(rows);
        setService(selected || rows.find((item) => !isWhatsAppOnlyService(item.id)) || rows[0]);
        setServiceError('');
      })
      .catch((e) => {
        if (!cancelled)
          setServiceError(e instanceof Error ? e.message : 'Could not load services.');
      })
      .finally(() => {
        if (!cancelled) setServicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [serviceId, searchParams]);

  useEffect(() => {
    const isClientTypeRoute = ['new', 'returning', 'guest'].includes(String(serviceId));
    const s = serviceList.find((x) => x.id === serviceId);
    // On client-type routes there is no matching service ID; pick a default and proceed.
    if (s || isClientTypeRoute) {
      setService(
        s || serviceList.find((item) => !isWhatsAppOnlyService(item.id)) || serviceList[0],
      );
      setStep(STEP_SERVICE);
      setDate('');
      setTime('');
      setName('');
      setEmail('');
      setPhone('');
      setPhotos([]);
      setPhotosConsent(false);
      setConsent(false);
      setDone(null);
      setApiError('');
      setQuestionnaireConditions([]);
      setQuestionnaireNoneApply(false);
      setQuestionnaireExtra('');
      setPolicyAccepted(false);
    }
  }, [serviceId, serviceList]);

  const [available, setAvailable] = useState<string[]>([]);
  const [availabilityByDate, setAvailabilityByDate] = useState<Record<string, string[]> | null>(
    null,
  );
  const [calendarAvailabilityReady, setCalendarAvailabilityReady] = useState(false);
  const [selectedAvailabilityLoading, setSelectedAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const calendarStartDate = useMemo(() => startOfDayUTC().toISOString().slice(0, 10), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(
          `/api/availability?from=${encodeURIComponent(calendarStartDate)}&days=${AVAILABILITY_FALLBACK.daysAhead}`,
        );
        const data = await response.json();
        if (!response.ok || !data.ok || !Array.isArray(data.days)) {
          throw new Error('Availability calendar response was invalid.');
        }
        const nextAvailability: Record<string, string[]> = {};
        for (const day of data.days) {
          if (typeof day.date !== 'string' || !Array.isArray(day.slots)) continue;
          nextAvailability[day.date] = day.slots
            .map((slot: { startTime?: unknown }) => slot.startTime)
            .filter(
              (startTime: unknown): startTime is string =>
                typeof startTime === 'string' && isAllowedBookingTime(startTime, day.date),
            );
        }
        if (cancelled) return;
        setAvailabilityByDate(nextAvailability);
        setCalendarAvailabilityReady(true);
        setAvailabilityError('');
      } catch (error) {
        console.error('[bookings] availability calendar request failed:', error);
        if (cancelled) return;
        setAvailabilityByDate({});
        setCalendarAvailabilityReady(true);
        setAvailabilityError('Could not load appointment availability. Please try again.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [calendarStartDate]);

  const dateOptions = useMemo<{ date: string; blocked: boolean }[]>(() => {
    const result: { date: string; blocked: boolean }[] = [];
    const today = startOfDayUTC();
    for (let i = 0; i < AVAILABILITY_FALLBACK.daysAhead; i++) {
      const d = addDaysUTC(today, i);
      const dateStr = d.toISOString().split('T')[0];
      const isOpenDay =
        AVAILABILITY_FALLBACK.openDays.includes(d.getUTCDay()) &&
        !AVAILABILITY_FALLBACK.blockedDates?.includes(dateStr);
      if (!isOpenDay) continue;
      const availableSlots = availabilityByDate?.[dateStr];
      const blocked = !availableSlots || availableSlots.length === 0;
      result.push({ date: dateStr, blocked });
    }
    return result;
  }, [availabilityByDate]);

  const visibleDateOptions = dateOptions;

  useEffect(() => {
    if (!date || !calendarAvailabilityReady) {
      setAvailable([]);
      setSelectedAvailabilityLoading(false);
      return;
    }

    const selectedDate = date;
    let cancelled = false;
    setAvailable([]);
    setSelectedAvailabilityLoading(true);
    setAvailabilityError('');

    void (async () => {
      try {
        const response = await fetch(`/api/availability?date=${encodeURIComponent(selectedDate)}`);
        const data = await response.json();
        if (!response.ok || !data.ok || !Array.isArray(data.slots)) {
          throw new Error('Selected date availability response was invalid.');
        }
        const slots = data.slots
          .map((slot: { startTime?: unknown }) => slot.startTime)
          .filter(
            (startTime: unknown): startTime is string =>
              typeof startTime === 'string' && isAllowedBookingTime(startTime, selectedDate),
          );
        if (cancelled) return;
        setAvailable(slots);
        setAvailabilityByDate((current) => ({ ...(current ?? {}), [selectedDate]: slots }));
        if (slots.length === 0) {
          setDate((current) => (current === selectedDate ? '' : current));
        }
      } catch (error) {
        console.error('[bookings] selected date availability request failed:', error);
        if (cancelled) return;
        setAvailable([]);
        setDate((current) => (current === selectedDate ? '' : current));
        setAvailabilityError('Could not confirm availability for this date. Please try again.');
      } finally {
        if (!cancelled) setSelectedAvailabilityLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [calendarAvailabilityReady, date]);

  const next = () => {
    setApiError('');
    const currentIndex = stepOrder.indexOf(step);

    if (step === STEP_SERVICE) {
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }

    if (step === STEP_QUESTIONNAIRE) {
      if (!questionnaireNoneApply && questionnaireConditions.length === 0) {
        setApiError('Please select any conditions that apply or confirm that none apply.');
        return;
      }
      if (questionnaireConditions.length > 0 && !questionnaireExtra.trim()) {
        setApiError('Please add details about the conditions you selected.');
        return;
      }
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }

    if (step === STEP_PHOTOS) {
      const missing = PHOTO_SLOTS.filter(
        (s) => s.required && !photos.some((p) => p.slotId === s.id),
      ).map((s) => s.label);
      if (missing.length) {
        setApiError(`Please add ${missing.join(' and ')} to continue.`);
        return;
      }
      if (!photosConsent) {
        setApiError('Please agree to share your photos for assessment.');
        return;
      }
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }

    if (step === STEP_DATETIME) {
      if (!date || !time) {
        setApiError('Please select a date and time to continue.');
        return;
      }
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }

    if (step === STEP_DETAILS) {
      if (!name.trim()) {
        setApiError('Please enter your full name.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setApiError('Please enter a valid email address.');
        return;
      }
      if (!/^[+0-9\s()-]{7,20}$/.test(phone.trim())) {
        setApiError('Please enter a valid phone number.');
        return;
      }
      if (service.tintGuideRequired && !consent) {
        setApiError('Please confirm you have read and understood the guide.');
        return;
      }
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }

    if (step === STEP_PAYMENT_WAITING) {
      if (!policyAccepted) {
        setApiError('Please accept the policies to continue.');
        return;
      }
      createBooking();
      return;
    }

    if (step === STEP_VERIFY_RETURNING) {
      if (!verifyPhone.trim() && !verifyEmail.trim()) {
        setApiError('Please provide a phone number or email address.');
        return;
      }
      setVerifying(true);
      setApiError('');
      verifyReturningClient();
      return;
    }

    if (step === STEP_WELCOME_BACK) {
      setStep(stepOrder[currentIndex + 1] ?? STEP_SERVICE);
      return;
    }
  };

  const prev = () => {
    setApiError('');
    const currentIndex = stepOrder.indexOf(step);
    setStep(stepOrder[currentIndex - 1] ?? STEP_SERVICE);
  };

  const verifyReturningClient = async () => {
    try {
      const res = await fetch('/api/bookings?action=verify-returning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: verifyPhone.trim() || undefined,
          email: verifyEmail.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.isReturning) {
        setApiError(
          data.message ||
            'No previous booking found for this contact. Please book as a new client instead.',
        );
        setVerifying(false);
        return;
      }
      // Pre-fill contact fields so the admin can reach this returning client
      setName(data.contact?.name || '');
      setEmail(data.contact?.email || '');
      setPhone(data.contact?.phone || '');
      setPreviousBooking(data.previousBooking || null);
      setStep(STEP_WELCOME_BACK);
      setVerifying(false);
    } catch {
      setApiError('Could not verify returning client. Please try again.');
      setVerifying(false);
    }
  };

  const createBooking = async () => {
    if (submitting) return;
    if (!policyAccepted) {
      setApiError('Please accept the policies to continue.');
      return;
    }
    if (
      needsQuestionnaire &&
      !questionnaireNoneApply &&
      questionnaireConditions.length === 0 &&
      !questionnaireExtra.trim()
    ) {
      setApiError('Please complete the brow health questionnaire before submitting.');
      return;
    }
    if (
      needsQuestionnaire &&
      !questionnaireNoneApply &&
      questionnaireConditions.length > 0 &&
      !questionnaireExtra.trim()
    ) {
      setApiError('Please add details about the conditions you selected.');
      return;
    }

    // --- Refresh availability right before submission -----------------------
    if (date) {
      try {
        const fresh = await fetch(`/api/availability?date=${encodeURIComponent(date)}`);
        const data = await fresh.json();
        if (!fresh.ok || !data.ok || !Array.isArray(data.slots)) {
          throw new Error('Availability refresh response was invalid.');
        }
        if (!data.slots.some((slot: { startTime?: unknown }) => slot.startTime === time)) {
          setApiError('That slot is no longer available. Please choose another time.');
          setAvailable((current) => current.filter((slot) => slot !== time));
          setAvailabilityByDate((current) => ({
            ...(current ?? {}),
            [date]: (current?.[date] ?? []).filter((slot) => slot !== time),
          }));
          setTime('');
          setDate('');
          return;
        }
      } catch (error) {
        console.error('[bookings] availability refresh failed:', error);
        setApiError('Could not confirm this slot is available. Please try again.');
        return;
      }
    }

    setSubmitting(true);
    setApiError('');
    try {
      const questionnairePayload = needsQuestionnaire
        ? {
            conditions: questionnaireConditions,
            noneApply: questionnaireNoneApply,
            extra: questionnaireExtra.trim(),
          }
        : undefined;

      let photoPayload: { name: string; mimeType: string; dataBase64: string }[] = [];
      if (showPhotos) {
        for (const p of photos) {
          try {
            photoPayload.push(await processImage(p.file, { quality: 0.7 }));
          } catch (e: any) {
            setApiError(
              e instanceof Error
                ? e.message
                : 'Could not read one of your photos. Please retake it or choose from gallery.',
            );
            setSubmitting(false);
            return;
          }
        }
      }

      let payload: any = {
        serviceId: service.id,
        date,
        time,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        note: '',
        clientType: clientType,
        questionnaire: questionnairePayload,
        policyAccepted: true,
        policyVersion: POLICY_VERSION,
        acceptedAt: new Date().toISOString(),
        requestType: 'request',
        photos: photoPayload,
      };
      if (photoPayload.length && new Blob([JSON.stringify(payload)]).size > MAX_PAYLOAD_BYTES) {
        photoPayload = await Promise.all(photos.map((p) => processImage(p.file, { quality: 0.4 })));
        payload = {
          ...payload,
          photos: photoPayload.map(({ name, mimeType, dataBase64 }) => ({
            name,
            mimeType,
            dataBase64,
          })),
        };
      }

      if (photoPayload.length && new Blob([JSON.stringify(payload)]).size > MAX_PAYLOAD_BYTES) {
        setApiError(
          'Your photos are too large to submit. Please retake them at a smaller size and try again.',
        );
        setSubmitting(false);
        return;
      }

      const result = await submitBooking(payload);
      if (!result.ok || !result.booking) {
        if (result.error?.includes('just been booked')) {
          setAvailable((current) => current.filter((slot) => slot !== time));
          setAvailabilityByDate((current) => ({
            ...(current ?? {}),
            [date]: (current?.[date] ?? []).filter((slot) => slot !== time),
          }));
          setTime('');
        }
        setApiError(result.error || 'Your request could not be submitted. Please try again.');
        setSubmitting(false);
        return;
      }
      const snapshottedService = {
        ...service,
        name: result.booking.service,
        price: result.booking.price,
      };
      setService(snapshottedService);
      setSubmissionNotice(result.message || '');
      const booking: LocalBooking = {
        ref: result.booking.ref,
        name,
        email,
        phone,
        serviceId: service.id,
        date,
        time,
        fee: RESERVATION_FEE_GHS,
        status: result.booking.status || 'Pending Approval',
        photo: photos.length ? photos.map((p) => p.name).join(', ') : undefined,
        paymentOption: 'request',
        amountPaid: 0,
        balanceDue: result.booking.price,
        paymentStatus: 'Unpaid',
        payToken: result.booking.payToken || undefined,
        clientType,
      };
      const all = [booking, ...getBookings()];
      try {
        localStorage.setItem(KEY, JSON.stringify(all));
      } catch (error) {
        console.error('[bookings] local availability cache write failed:', error);
      }
      setDone(booking);
      setSmsNotice(
        result.customerNotificationStatus === 'sent'
          ? null
          : result.customerNotificationStatus === 'stubbed'
            ? 'SMS notifications are running in test mode on this line — the studio has still received your request and will contact you directly.'
            : 'We could not send an SMS receipt, but the studio has your booking details and will contact you.',
      );
      setSubmitting(false);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'Could not reach the booking service. Please try again later.',
      );
      setSubmitting(false);
    }
  };

  const serviceName = (id: string) => serviceList.find((s) => s.id === id)?.name || id;

  if (servicesLoading) {
    return (
      <main className="booking" id="content">
        <p role="status">Loading services…</p>
      </main>
    );
  }
  if (serviceError || !serviceList.length) {
    return (
      <main className="booking" id="content">
        <p role="alert" className="booking-error">
          {serviceError || 'No services are available right now. Please contact the studio.'}
        </p>
      </main>
    );
  }

  if (isWhatsAppOnlyService(service.id)) {
    return (
      <main className="booking" id="content">
        <div className="booking-layout">
          <section className="booking-form">
            <SectionHeading align="left">
              Book via <em>WhatsApp.</em>
            </SectionHeading>
            <p className="booking-sub">
              {service.name} is booked directly through WhatsApp. No online booking request or
              reservation payment is taken for this service.
            </p>
            <a
              className="btn btn-primary"
              href={createWhatsAppUrl(
                business.phone,
                `Hi StyledByC, I'm interested in ${service.name}. Please let me know how to book.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              Contact StyledByC on WhatsApp <ArrowRight size={14} />
            </a>
            <button
              className="booking-back"
              type="button"
              onClick={() => navigate('/services')}
              style={{ minHeight: 44, marginTop: 16 }}
            >
              <ArrowLeft size={15} /> Back to services
            </button>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="booking" id="content">
      <div className="booking-header">
        <button
          className="booking-back"
          type="button"
          onClick={() => {
            if (step === STEP_SERVICE) {
              navigate('/services');
            } else if (done) {
              navigate('/services');
            } else {
              prev();
            }
          }}
          style={{ minHeight: 44 }}
        >
          <ArrowLeft size={15} />
          {step === STEP_SERVICE ? 'Back to services' : done ? 'Back to services' : 'Previous step'}
        </button>
        <div className="booking-progress">
          <p className="small">Send a request</p>
          <div className="progress-steps">
            {stepOrder.map((sId) => (
              <div
                key={sId}
                className={`progress-step ${step === sId ? 'active' : stepOrder.indexOf(sId) < currentStepIndex ? 'done' : ''}`}
              >
                <div className="step-circle">
                  {stepOrder.indexOf(sId) <= currentStepIndex ? <Check size={14} /> : sId}
                </div>
                <span className="step-label">{STEP_LABELS[sId]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="booking-layout">
        <section className="booking-form">
          {step === STEP_SERVICE && (
            <>
              <SectionHeading align="left">
                Choose your <em>service.</em>
              </SectionHeading>
              <p className="booking-sub">Select the treatment you would like to book.</p>
              <label className="booking-field">
                <span>Service</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {serviceList
                    .filter((s) => !isWhatsAppOnlyService(s.id))
                    .map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`choice ${service.id === s.id ? 'selected' : ''}`}
                        onClick={() => {
                          setService(s);
                          setTime('');
                          setStep(stepOrder[stepOrder.indexOf(STEP_SERVICE) + 1] ?? STEP_SERVICE);
                        }}
                        style={{ minHeight: 44 }}
                      >
                        <input
                          type="radio"
                          name="service"
                          id={`service-${idx}`}
                          checked={service.id === s.id}
                          readOnly
                        />
                        <span>
                          <span className="choice-name">{s.name}</span>
                          <span className="choice-meta">
                            {s.duration} min · {s.category}
                          </span>
                        </span>
                        <span className="choice-price">{money(s.price)}</span>
                      </button>
                    ))}
                </div>
              </label>
            </>
          )}

          {step === STEP_VERIFY_RETURNING && (
            <>
              <SectionHeading align="left" as="h1">
                Verify <em>returning client.</em>
              </SectionHeading>
              <p className="booking-sub">
                Please enter the phone number or email address you used for a previous booking so we
                can confirm you are a returning client and pull up your details.
              </p>
              <div className="booking-field">
                <label htmlFor="verifyPhone">Phone number</label>
                <input
                  id="verifyPhone"
                  value={verifyPhone}
                  onChange={(e) => setVerifyPhone(e.target.value)}
                  placeholder="+233 ..."
                  style={{ minHeight: 44, fontSize: 16 }}
                  disabled={verifying}
                />
              </div>
              <div className="booking-field">
                <label htmlFor="verifyEmail">Email address</label>
                <input
                  id="verifyEmail"
                  type="email"
                  value={verifyEmail}
                  onChange={(e) => setVerifyEmail(e.target.value)}
                  placeholder="you@example.com"
                  style={{ minHeight: 44, fontSize: 16 }}
                  disabled={verifying}
                />
              </div>
              <p className="small" style={{ color: 'var(--sb-grey)', marginTop: 12 }}>
                We will look up your previous booking to confirm your returning status. Your contact
                details will be saved with this booking so the studio can reach you.
              </p>

              <div className="booking-progress">
                <p className="small">Verify your return</p>
                <div className="progress-steps">
                  {[STEP_VERIFY_RETURNING, STEP_WELCOME_BACK, STEP_DATETIME].map((sId) => (
                    <div
                      key={sId}
                      className={`progress-step ${
                        step === sId
                          ? 'active'
                          : stepOrder.indexOf(sId) < stepOrder.indexOf(step)
                            ? 'done'
                            : ''
                      }`}
                    >
                      <div className="step-circle">
                        {stepOrder.indexOf(sId) <= stepOrder.indexOf(step) ? (
                          <Check size={14} />
                        ) : (
                          sId
                        )}
                      </div>
                      <span className="step-label">{STEP_LABELS[sId]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === STEP_WELCOME_BACK && previousBooking && (
            <>
              <SectionHeading align="left" as="h1">
                Welcome <em>back.</em>
              </SectionHeading>
              <p className="booking-sub">
                We found your previous booking. Here is what we have on file:
              </p>

              <div
                className="booking-field"
                style={{
                  border: '1px solid var(--sb-border)',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                  marginBottom: 20,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 15, color: 'var(--sb-grey)' }}>Last service</span>
                  <b style={{ fontSize: 15 }}>{previousBooking.service}</b>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 15, color: 'var(--sb-grey)' }}>Booking reference</span>
                  <span style={{ fontSize: 15, fontFamily: 'monospace' }}>
                    {previousBooking.ref}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 15, color: 'var(--sb-grey)' }}>Status</span>
                  <span
                    style={{
                      fontSize: 14,
                      padding: '2px 8px',
                      borderRadius: 4,
                      background: '#f0ebe4',
                      color: 'var(--sb-black)',
                    }}
                  >
                    {previousBooking.status}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                  }}
                >
                  <span style={{ fontSize: 15, color: 'var(--sb-grey)' }}>Booked on</span>
                  <b style={{ fontSize: 15 }}>
                    {new Date(previousBooking.bookedAt).toLocaleDateString(undefined, {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </b>
                </div>
              </div>

              <p className="booking-sub">
                Your contact details have been pre-filled from your previous booking. Select your
                appointment date and time below.
              </p>

              <div className="booking-actions" style={{ marginTop: 20 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setStep(STEP_VERIFY_RETURNING)}
                  style={{ minHeight: 44, fontSize: 16 }}
                >
                  Use different contact
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    setStep(stepOrder[stepOrder.indexOf(STEP_WELCOME_BACK) + 1] ?? STEP_SERVICE)
                  }
                  style={{ minHeight: 44, fontSize: 16 }}
                >
                  Select date & time <ArrowRight size={16} />
                </button>
              </div>
            </>
          )}

          {step === STEP_WELCOME_BACK && !previousBooking && (
            <>
              <SectionHeading align="left" as="h1">
                Verify <em>returning client.</em>
              </SectionHeading>
              <p className="booking-sub" style={{ color: '#b00020' }}>
                We could not find your previous booking details. Please verify again or book as a
                new client.
              </p>
              <div className="booking-actions" style={{ marginTop: 20, gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setStep(STEP_VERIFY_RETURNING)}
                  style={{ minHeight: 44, fontSize: 16 }}
                >
                  Verify again
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/book/new')}
                  style={{ minHeight: 44, fontSize: 16 }}
                >
                  Book as new client
                </button>
              </div>
            </>
          )}

          {step === STEP_QUESTIONNAIRE && needsQuestionnaire && (
            <>
              <SectionHeading align="left" as="h1">
                Skin &amp; health <em>questionnaire</em>
              </SectionHeading>
              <p className="booking-sub">
                Answering honestly keeps you safe. A Yes does not automatically stop your booking.
                It helps us assess the best option for you.
              </p>
              <fieldset className="booking-field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontSize: 16, marginBottom: 8 }}>
                  Tick any conditions that apply to you:
                </legend>
                {BROW_QUESTIONNAIRE_ITEMS.map((item, qIdx) => (
                  <label
                    key={item}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      fontSize: 15,
                      minHeight: 44,
                      padding: '8px 0',
                      borderBottom: '1px solid #f0ebe4',
                    }}
                  >
                    <input
                      type="checkbox"
                      id={`q-condition-${qIdx}`}
                      checked={questionnaireConditions.includes(item)}
                      onChange={(event) => {
                        setQuestionnaireNoneApply(false);
                        setQuestionnaireConditions((previous) =>
                          event.target.checked
                            ? [...previous, item]
                            : previous.filter((condition) => condition !== item),
                        );
                      }}
                      style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }}
                    />
                    {item}
                  </label>
                ))}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 15,
                    minHeight: 44,
                    padding: '10px 0',
                  }}
                >
                  <input
                    type="checkbox"
                    id="q-none-apply"
                    checked={questionnaireNoneApply}
                    onChange={(event) => {
                      setQuestionnaireNoneApply(event.target.checked);
                      if (event.target.checked) setQuestionnaireConditions([]);
                    }}
                    style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }}
                  />
                  None of these apply to me
                </label>
              </fieldset>
              <div className="booking-field">
                <label htmlFor="qextra" style={{ fontSize: 16 }}>
                  Please explain any conditions you selected and share any allergies, products used
                  around your brows, previous tints, or other details the artist should know.
                  Details are required if you selected a condition.
                </label>
                <textarea
                  id="qextra"
                  value={questionnaireExtra}
                  onChange={(e) => setQuestionnaireExtra(e.target.value)}
                  maxLength={BROW_QUESTIONNAIRE_MAX_LENGTH}
                  rows={4}
                  style={{ fontSize: 16, padding: 10 }}
                />
                <span className="admin-meta">
                  {questionnaireExtra.length}/{BROW_QUESTIONNAIRE_MAX_LENGTH} characters
                </span>
              </div>
            </>
          )}

          {step === STEP_PHOTOS && showPhotos && (
            <>
              <SectionHeading align="left" as="h1">
                Brow <em>photos.</em>
              </SectionHeading>
              <p className="booking-sub">
                Please share two photos of your brows so we can assess them before your appointment.
              </p>
              {PHOTO_SLOTS.map((slot) => (
                <div key={slot.id} style={{ marginBottom: 20 }}>
                  <PhotoCapture
                    slot={slot}
                    photo={photos.find((p) => p.slotId === slot.id) || null}
                    onChange={(p) =>
                      setPhotos((prev) => {
                        const next = prev.filter((x) => x.slotId !== slot.id);
                        if (p) next.push(p);
                        return next;
                      })
                    }
                  />
                </div>
              ))}
              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <p style={{ fontSize: 16, color: 'var(--sb-grey)', marginBottom: 10 }}>
                  Your photos are used only so we can assess your brows before your appointment, and
                  are kept private.
                </p>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 16,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    id="photos-consent"
                    checked={photosConsent}
                    onChange={(e) => setPhotosConsent(e.target.checked)}
                    style={{
                      width: 20,
                      height: 20,
                      marginTop: 2,
                      accentColor: '#101010',
                      minWidth: 20,
                    }}
                  />
                  <span>I agree to share these photos for assessment.</span>
                </label>
              </div>
            </>
          )}

          {step === STEP_DATETIME && (
            <>
              <SectionHeading align="left" as="h1">
                Pick your <em>date and time.</em>
              </SectionHeading>
              <p className="booking-sub">Select a day and an available appointment slot.</p>
              <div className="booking-field">
                <span className="booking-field-label">Appointment date</span>
                <div className="times">
                  {!calendarAvailabilityReady ? (
                    <p className="no-slots">Checking available dates...</p>
                  ) : visibleDateOptions.length > 0 ? (
                    visibleDateOptions.map(({ date: d, blocked }) => (
                      <button
                        key={d}
                        type="button"
                        disabled={blocked}
                        className={`time-chip ${
                          blocked ? 'unavailable' : ''
                        } ${date === d ? 'selected' : ''}`}
                        onClick={
                          blocked
                            ? undefined
                            : () => {
                                if (date === d) return;
                                setDate(d);
                                setTime('');
                                setAvailable([]);
                                setSelectedAvailabilityLoading(true);
                              }
                        }
                        style={{ minHeight: 44, fontSize: 16 }}
                      >
                        {new Date(d + 'T00:00:00').toLocaleDateString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })}
                        {blocked && <span className="unavailable-label">Unavailable</span>}
                      </button>
                    ))
                  ) : (
                    <p className="no-slots">
                      No dates are currently available. Please check back soon or contact the
                      studio.
                    </p>
                  )}
                  {availabilityError && (
                    <p className="form-error" role="alert">
                      {availabilityError}
                    </p>
                  )}
                </div>
              </div>
              <div className="booking-field">
                <span className="booking-field-label">Appointment time</span>
                <div className="times">
                  {date ? (
                    selectedAvailabilityLoading ? (
                      <p className="no-slots">Checking this date's latest availability...</p>
                    ) : available.length ? (
                      available.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`time-chip ${time === t ? 'selected' : ''}`}
                          onClick={() => setTime(t)}
                          style={{ minHeight: 44, fontSize: 16 }}
                        >
                          {timeLabel(t)}
                        </button>
                      ))
                    ) : (
                      <p className="no-slots">
                        No available times right now. Please check back soon or contact the studio.
                      </p>
                    )
                  ) : (
                    <p className="no-slots">Choose a date to view times.</p>
                  )}
                </div>
              </div>
            </>
          )}

          {step === STEP_DETAILS && (
            <>
              <SectionHeading align="left" as="h1">
                A few <em>details, please.</em>
              </SectionHeading>
              <p className="booking-sub">Tell us how to reach you about your appointment.</p>
              <div className="booking-field">
                <label htmlFor="name">Full name</label>
                <input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  style={{ minHeight: 44, fontSize: 16 }}
                />
              </div>
              <div className="contact-fields">
                <div className="booking-field">
                  <label htmlFor="email">Email address</label>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    style={{ minHeight: 44, fontSize: 16 }}
                  />
                </div>
                <div className="booking-field">
                  <label htmlFor="phone">Phone number</label>
                  <input
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+233 ..."
                    style={{ minHeight: 44, fontSize: 16 }}
                  />
                </div>
              </div>
              {service.tintGuideRequired && (
                <div
                  className="booking-field"
                  style={{
                    border: '1px solid #e6e0d8',
                    borderRadius: 6,
                    padding: 16,
                    background: '#fffdfa',
                  }}
                >
                  <h3 style={{ marginBottom: 8, fontSize: 16 }}>Hybrid tint preparation</h3>
                  <p style={{ fontSize: 14, color: 'var(--sb-grey)', marginBottom: 12 }}>
                    By booking, you confirm you have read and understood the pre-appointment guide
                    and will disclose relevant conditions to the artist.
                  </p>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      fontSize: 14,
                      color: '#252321',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      id="tint-preparation-consent"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      style={{ width: 18, height: 18, marginTop: 2, accentColor: '#101010' }}
                    />
                    I have read and understood the guide and will disclose relevant concerns to the
                    artist.
                  </label>
                </div>
              )}
            </>
          )}

          {isReviewStep && !done && (
            <>
              <SectionHeading align="left" as="h1">
                Review &amp; <em>send request</em>
              </SectionHeading>
              <p className="booking-sub">Review your details before sending.</p>

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <b style={{ fontSize: 16 }}>Service</b>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setStep(STEP_SERVICE)}
                    style={{ minHeight: 44 }}
                  >
                    Edit
                  </button>
                </div>
                <p style={{ fontSize: 16 }}>
                  {service.name} · {service.duration} min · {money(service.price)}
                </p>
              </div>

              {stepOrder.includes(STEP_DATETIME) && (
                <div
                  className="booking-field"
                  style={{
                    border: '1px solid #e6e0d8',
                    borderRadius: 6,
                    padding: 16,
                    background: '#fffdfa',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <b style={{ fontSize: 16 }}>Date &amp; time</b>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setStep(STEP_DATETIME)}
                      style={{ minHeight: 44 }}
                    >
                      Edit
                    </button>
                  </div>
                  <p style={{ fontSize: 16 }}>
                    {dateLabel(date)} · {timeLabel(time)}
                  </p>
                </div>
              )}

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <b style={{ fontSize: 16 }}>Your details</b>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setStep(STEP_DETAILS)}
                    style={{ minHeight: 44 }}
                  >
                    Edit
                  </button>
                </div>
                <p style={{ fontSize: 16, marginBottom: 4 }}>{name}</p>
                <p style={{ fontSize: 16, marginBottom: 4 }}>{email}</p>
                <p style={{ fontSize: 16 }}>{phone}</p>
              </div>

              {needsQuestionnaire && (
                <div
                  className="booking-field"
                  style={{
                    border: '1px solid #e6e0d8',
                    borderRadius: 6,
                    padding: 16,
                    background: '#fffdfa',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <b style={{ fontSize: 16 }}>Questionnaire answers</b>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setStep(STEP_QUESTIONNAIRE)}
                      style={{ minHeight: 44 }}
                    >
                      Edit
                    </button>
                  </div>
                  {questionnaireNoneApply ? (
                    <p style={{ fontSize: 15, marginBottom: 6 }}>No listed conditions apply.</p>
                  ) : (
                    questionnaireConditions.map((condition) => (
                      <p key={condition} style={{ fontSize: 15, marginBottom: 6 }}>
                        Selected: {condition}
                      </p>
                    ))
                  )}
                  {questionnaireExtra && (
                    <p style={{ fontSize: 15, marginTop: 8 }}>
                      <span style={{ color: 'var(--sb-grey)' }}>Additional details:</span>{' '}
                      {questionnaireExtra}
                    </p>
                  )}
                </div>
              )}

              {showPhotos && (
                <div
                  className="booking-field"
                  style={{
                    border: '1px solid #e6e0d8',
                    borderRadius: 6,
                    padding: 16,
                    background: '#fffdfa',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <b style={{ fontSize: 16 }}>Brow photos</b>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setStep(STEP_PHOTOS)}
                      style={{ minHeight: 44 }}
                    >
                      Edit
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {photos.map((p) => (
                      <div
                        key={`${p.slotId}-${p.name}`}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <img
                          src={p.preview}
                          alt={p.name}
                          width={80}
                          height={80}
                          style={{
                            width: 80,
                            height: 80,
                            objectFit: 'cover',
                            borderRadius: 6,
                            border: '1px solid #e6e0d8',
                          }}
                        />
                        <span style={{ fontSize: 13, color: 'var(--sb-grey)' }}>{p.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 16,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    id="policy-accepted"
                    checked={policyAccepted}
                    onChange={(e) => setPolicyAccepted(e.target.checked)}
                    style={{
                      width: 20,
                      height: 20,
                      marginTop: 2,
                      accentColor: '#101010',
                      minWidth: 20,
                    }}
                  />
                  <span>
                    I have read and agree to the{' '}
                    <a
                      href="/guide"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-link"
                      style={{ display: 'inline' }}
                    >
                      Booking &amp; Appointment Policies and the Pre-appointment guide
                    </a>
                    .
                  </span>
                </label>
              </div>

              <div className="booking-field">
                <p style={{ fontSize: 15, color: 'var(--sb-grey)' }}>
                  This is a request, not a confirmed booking. We will review it and reply by SMS. If
                  approved, you will have {PAYMENT_WINDOW_MINUTES} minutes to pay the GH₵
                  {RESERVATION_FEE_GHS} reservation fee to secure your slot.
                </p>
              </div>
            </>
          )}

          {step === STEP_PAYMENT_WAITING && (
            <>
              <SectionHeading align="left" as="h1">
                Almost <em>done.</em>
              </SectionHeading>
              <p className="booking-sub">
                Review your selection before we send your checkout link by SMS.
              </p>

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <b style={{ fontSize: 16 }}>Service</b>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setStep(STEP_SERVICE)}
                    style={{ minHeight: 44 }}
                  >
                    Edit
                  </button>
                </div>
                <p style={{ fontSize: 16 }}>
                  {service.name} · {service.duration} min · {money(service.price)}
                </p>
              </div>

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <b style={{ fontSize: 16 }}>Date &amp; time</b>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setStep(STEP_DATETIME)}
                    style={{ minHeight: 44 }}
                  >
                    Edit
                  </button>
                </div>
                <p style={{ fontSize: 16 }}>
                  {dateLabel(date)} · {timeLabel(time)}
                </p>
              </div>

              <div
                className="booking-field"
                style={{
                  border: '1px solid #e6e0d8',
                  borderRadius: 6,
                  padding: 16,
                  background: '#fffdfa',
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 16,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    id="policy-accepted-payment"
                    checked={policyAccepted}
                    onChange={(e) => setPolicyAccepted(e.target.checked)}
                    style={{
                      width: 20,
                      height: 20,
                      marginTop: 2,
                      accentColor: '#101010',
                      minWidth: 20,
                    }}
                  />
                  <span>
                    I have read and agree to the{' '}
                    <a
                      href="/guide"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-link"
                      style={{ display: 'inline' }}
                    >
                      Booking &amp; Appointment Policies
                    </a>
                    .
                  </span>
                </label>
              </div>
              <div className="booking-field">
                <p style={{ fontSize: 15, color: 'var(--sb-grey)' }}>
                  Your request has been submitted. We will review it and reply by SMS. If approved,
                  you will have {PAYMENT_WINDOW_MINUTES} minutes to pay the GH₵
                  {RESERVATION_FEE_GHS} reservation fee to secure your slot.
                </p>
              </div>
            </>
          )}

          {apiError && (
            <p className="form-error" style={{ color: '#b00020', fontSize: 15 }}>
              {apiError}
            </p>
          )}

          {!done && !isReviewStep && (
            <div className="booking-actions">
              {showBack && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={prev}
                  style={{ minHeight: 44, fontSize: 16 }}
                >
                  Previous
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={next}
                style={{ minHeight: 44, fontSize: 16 }}
              >
                Continue <ArrowRight size={16} />
              </button>
            </div>
          )}

          {isReviewStep && !done && (
            <div className="booking-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={prev}
                style={{ minHeight: 44, fontSize: 16 }}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={createBooking}
                disabled={submitting || !policyAccepted}
                style={{
                  minHeight: 44,
                  fontSize: 16,
                  opacity: submitting || !policyAccepted ? 0.6 : 1,
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Sending request
                  </>
                ) : (
                  'Send request'
                )}
              </button>
            </div>
          )}

          {step === STEP_PAYMENT_WAITING && !done && (
            <div className="booking-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={prev}
                style={{ minHeight: 44, fontSize: 16 }}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => next()}
                disabled={submitting || !policyAccepted}
                style={{
                  minHeight: 44,
                  fontSize: 16,
                  opacity: submitting || !policyAccepted ? 0.6 : 1,
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Submitting
                  </>
                ) : (
                  'Submit request'
                )}
              </button>
            </div>
          )}
        </section>

        <aside className="booking-summary">
          <div className="summary-card">
            <h2>Request summary</h2>
            <div className="summary-row">
              <span>Service</span>
              <b>{service.name}</b>
            </div>
            <div className="summary-row">
              <span>Duration</span>
              <b>{service.duration} min</b>
            </div>
            <div className="summary-row">
              <span>Price</span>
              <b>{money(service.price)}</b>
            </div>
            <div className="summary-total">
              <span>To pay if approved</span>
              <b>GH₵{RESERVATION_FEE_GHS}</b>
            </div>
            <p className="small" style={{ marginTop: 8 }}>
              {PAYMENT_WINDOW_MINUTES} min window to pay after approval
            </p>
          </div>
          <div style={{ marginTop: 24 }}>
            <p style={{ fontSize: 14, color: 'var(--sb-grey)', marginBottom: 12 }}>
              Questions? Contact the studio.
            </p>
            <a href="mailto:freemancedil69@gmail.com" className="btn-link">
              <Mail size={14} /> Contact the studio
            </a>
          </div>
        </aside>
      </div>

      {done && (
        <main className="booking confirmation" id="content">
          <div className="confirmation-card">
            <div className="confirmation-icon">
              <Check size={28} />
            </div>
            <h1 style={{ marginBottom: 16 }}>Request sent.</h1>
            {submissionNotice && (
              <p role="alert" style={{ marginBottom: 16, color: '#b00020' }}>
                {submissionNotice}
              </p>
            )}
            {smsNotice && (
              <p role="note" style={{ marginBottom: 16, color: 'var(--sb-grey)', fontSize: 14 }}>
                {smsNotice}
              </p>
            )}
            <p
              style={{
                marginBottom: 16,
                maxWidth: 520,
                marginLeft: 'auto',
                marginRight: 'auto',
                color: 'var(--sb-grey)',
                fontSize: 16,
              }}
            >
              This is a request, not a confirmed booking. We will review it and reply by SMS. If
              approved, you will have {PAYMENT_WINDOW_MINUTES} minutes to pay the GH₵
              {RESERVATION_FEE_GHS} reservation fee to secure your slot.
            </p>
            <div className="confirmation-details">
              <dl>
                <dt>Booking reference</dt>
                <dd>{done.ref}</dd>
                <dt>Service</dt>
                <dd>{serviceName(done.serviceId)}</dd>
                <dt>Date &amp; time</dt>
                <dd>
                  {dateLabel(done.date)} · {timeLabel(done.time)}
                </dd>
                <dt>Status</dt>
                <dd>{done.status}</dd>
                <dt>Client type</dt>
                <dd>{done.clientType === 'returning' ? 'Returning client' : 'New client'}</dd>
              </dl>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 24 }}>
              {done.status === 'approved_awaiting_payment' && done.payToken ? (
                <>
                  <p style={{ marginBottom: 8, color: 'var(--sb-grey)', fontSize: 14 }}>
                    Your booking is approved! Pay now to secure your slot:
                  </p>
                  <a
                    href={`/checkout/${encodeURIComponent(done.ref)}?t=${encodeURIComponent(done.payToken)}`}
                    className="btn btn-primary"
                    style={{ minHeight: 48, fontSize: 16 }}
                  >
                    Pay Reservation Fee
                  </a>
                </>
              ) : (
                <>
                  <p style={{ marginBottom: 8, color: 'var(--sb-grey)', fontSize: 14 }}>
                    We will review your booking and reply by SMS. If you don’t receive a message,
                    contact the studio with your booking reference:
                  </p>
                  <p style={{ marginTop: 10, color: 'var(--sb-grey)', fontSize: 14 }}>
                    Booking reference: <strong>{done.ref}</strong>
                  </p>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate('/')}
                style={{ minHeight: 44, fontSize: 16 }}
              >
                Back to home
              </button>
            </div>
          </div>
        </main>
      )}
    </main>
  );
}
