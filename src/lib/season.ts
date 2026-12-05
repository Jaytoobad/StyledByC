/**
 * Seasonal theme rules for StyledByC.
 *
 * The calendar is evaluated in UTC. Ghana (GMT) does not observe daylight saving,
 * so UTC midnight is exactly midnight in Accra — the theme flips at the same moment
 * for every visitor, wherever their device clock says they are.
 *
 *   1 Dec – 31 Dec  → Christmas
 *   1 Jan –  7 Jan  → New Year
 *   otherwise       → no seasonal theme
 */

export type SeasonMode = 'christmas' | 'newyear' | 'none';
export type SeasonPhase = 'countdown' | 'day' | 'after' | 'none';

export const CHRISTMAS_DAY = 25;
export const NEW_YEAR_LAST_DAY = 7;

/** Routes that must always stay clean: admin tools and payment pages. */
const THEME_FREE_PREFIXES = ['/admin', '/pay', '/checkout'];

/** Routes where the welcome pop-up would get in the way of a task in progress. */
const GREETING_FREE_PREFIXES = [
  ...THEME_FREE_PREFIXES,
  '/book',
  '/booking-confirmation',
  '/my-bookings',
];

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isThemeSuppressedPath(pathname: string): boolean {
  return matchesPrefix(pathname, THEME_FREE_PREFIXES);
}

export function isGreetingSuppressedPath(pathname: string): boolean {
  return matchesPrefix(pathname, GREETING_FREE_PREFIXES);
}

/** Reads ?previewSeason=christmas|newyear|none. Anything else is ignored. */
export function readPreviewSeason(search: string): SeasonMode | null {
  const value = new URLSearchParams(search).get('previewSeason');
  if (value === 'christmas' || value === 'newyear' || value === 'none') return value;
  return null;
}

export function getActiveSeason(date: Date = new Date()): SeasonMode {
  const month = date.getUTCMonth(); // 0 = Jan, 11 = Dec
  const day = date.getUTCDate();

  if (month === 11) return 'christmas';
  if (month === 0 && day <= NEW_YEAR_LAST_DAY) return 'newyear';
  return 'none';
}

/** Where we are inside the Christmas season (used for wording only). */
export function getSeasonPhase(season: SeasonMode, date: Date = new Date()): SeasonPhase {
  if (season === 'none') return 'none';
  if (season === 'newyear') return 'day';
  const day = date.getUTCDate();
  if (day < CHRISTMAS_DAY) return 'countdown';
  if (day === CHRISTMAS_DAY) return 'day';
  return 'after';
}

/** Whole days left until 25 December (0 on Christmas Day, never negative). */
export function getDaysUntilChristmas(date: Date = new Date()): number {
  if (date.getUTCMonth() !== 11) return 0;
  return Math.max(0, CHRISTMAS_DAY - date.getUTCDate());
}

/** The year being welcomed in: 1–7 Jan → this year, a December preview → next year. */
export function getNewYearLabel(date: Date = new Date()): number {
  return date.getUTCMonth() === 11 ? date.getUTCFullYear() + 1 : date.getUTCFullYear();
}

/** Milliseconds until the next UTC midnight, so an open tab can switch theme on time. */
export function msUntilNextUtcMidnight(date: Date = new Date()): number {
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return next - date.getTime();
}

/* ---------- Greeting pop-up: show once at the start of each visit (browser session) ---------- */

export function greetingStorageKey(season: SeasonMode, date: Date = new Date()): string {
  return `styledbyc_greeting_${season}_${date.getUTCFullYear()}`;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    // sessionStorage lasts for one visit: a returning client sees the greeting again next time.
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    // Storage can be blocked (private mode, strict browser settings).
    return null;
  }
}

export function hasSeenGreeting(key: string, storage: StorageLike | null = defaultStorage()) {
  if (!storage) return false;
  try {
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function markGreetingSeen(key: string, storage: StorageLike | null = defaultStorage()) {
  if (!storage) return;
  try {
    storage.setItem(key, '1');
  } catch {
    // Not being able to remember is fine: the visitor may simply see it again.
  }
}
