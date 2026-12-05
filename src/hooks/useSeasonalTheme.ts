import { createContext, useContext } from 'react';
import { getActiveSeason, type SeasonMode, type SeasonPhase } from '../lib/season';

export type { SeasonMode, SeasonPhase };
export { getActiveSeason };

export interface SeasonalThemeValue {
  /** The theme currently applied to the page ('none' on admin and payment routes). */
  season: SeasonMode;
  phase: SeasonPhase;
  isSeasonal: boolean;
  /** True when the theme was forced with ?previewSeason=… (used for testing). */
  isPreview: boolean;
  daysUntilChristmas: number;
  /** The year being welcomed in during the New Year theme. */
  newYear: number;
  /** The moment the theme was last evaluated. */
  now: Date;
}

const DEFAULT_VALUE: SeasonalThemeValue = {
  season: 'none',
  phase: 'none',
  isSeasonal: false,
  isPreview: false,
  daysUntilChristmas: 0,
  newYear: new Date().getUTCFullYear(),
  now: new Date(),
};

export const SeasonalThemeContext = createContext<SeasonalThemeValue>(DEFAULT_VALUE);

export function useSeasonalTheme(): SeasonalThemeValue {
  return useContext(SeasonalThemeContext);
}
