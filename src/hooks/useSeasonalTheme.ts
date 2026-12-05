import { useEffect, useState } from 'react';

export type SeasonMode = 'christmas' | 'newyear' | 'none';

export function getActiveSeason(date = new Date()): SeasonMode {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('previewSeason');
    if (preview === 'christmas' || preview === 'newyear') {
      return preview;
    }
  }

  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  const day = date.getDate();

  if (month === 11) {
    return 'christmas';
  }
  if (month === 0 && day >= 1 && day <= 7) {
    return 'newyear';
  }
  return 'none';
}

export function useSeasonalTheme() {
  const [season, setSeason] = useState<SeasonMode>('none');

  useEffect(() => {
    const current = getActiveSeason();
    setSeason(current);

    if (current !== 'none') {
      document.documentElement.dataset.season = current;
    } else {
      delete document.documentElement.dataset.season;
    }

    return () => {
      delete document.documentElement.dataset.season;
    };
  }, []);

  return {
    season,
    isSeasonal: season !== 'none',
  };
}
