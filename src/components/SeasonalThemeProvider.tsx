import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { SeasonalThemeContext, type SeasonalThemeValue } from '../hooks/useSeasonalTheme';
import {
  getActiveSeason,
  getDaysUntilChristmas,
  getNewYearLabel,
  getSeasonPhase,
  isThemeSuppressedPath,
  msUntilNextUtcMidnight,
  readPreviewSeason,
} from '../lib/season';

/**
 * Single source of truth for the seasonal theme.
 *  - Works out the season once (UTC calendar, see lib/season.ts).
 *  - Switches the theme off on admin and payment routes.
 *  - Writes data-season / data-season-phase on <html> before the first paint.
 *  - Re-checks at the next midnight, so an open tab flips on time.
 */
export function SeasonalThemeProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [now, setNow] = useState(() => new Date());
  // Captured once so a preview survives in-app navigation.
  const [preview] = useState(() =>
    typeof window === 'undefined' ? null : readPreviewSeason(window.location.search),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), msUntilNextUtcMidnight(now) + 1000);
    const refresh = () => setNow(new Date());
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [now]);

  const value = useMemo<SeasonalThemeValue>(() => {
    const calendarSeason = preview ?? getActiveSeason(now);
    const season = isThemeSuppressedPath(pathname) ? 'none' : calendarSeason;
    return {
      season,
      phase: getSeasonPhase(season, now),
      isSeasonal: season !== 'none',
      isPreview: preview !== null,
      daysUntilChristmas: getDaysUntilChristmas(now),
      newYear: getNewYearLabel(now),
      now,
    };
  }, [now, pathname, preview]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (value.season === 'none') {
      delete root.dataset.season;
      delete root.dataset.seasonPhase;
    } else {
      root.dataset.season = value.season;
      root.dataset.seasonPhase = value.phase;
    }
    return () => {
      delete root.dataset.season;
      delete root.dataset.seasonPhase;
    };
  }, [value.season, value.phase]);

  return <SeasonalThemeContext.Provider value={value}>{children}</SeasonalThemeContext.Provider>;
}
