import React from 'react';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';

export const SeasonalBanner: React.FC = () => {
  const { season } = useSeasonalTheme();

  if (season === 'none') return null;

  const text =
    season === 'christmas'
      ? '✦ Merry Christmas from StyledByC — Book your December brow appointment early while slots last ✦'
      : '✦ Happy New Year from StyledByC — Start the year fresh with your January brow session ✦';

  return (
    <div className="sbc-top-banner" role="region" aria-label="Seasonal announcement">
      <span>{text}</span>
    </div>
  );
};
