import React from 'react';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';

const COUNT = 26;

export function SeasonalHeroSparkles() {
  const { season } = useSeasonalTheme();

  if (season === 'none') return null;

  const dots = Array.from({ length: COUNT }, (_, i) => {
    const left = (i * 37) % 100;
    const top = (i * 59) % 100;
    const size = 2.5 + (i % 4);
    const delay = (i * 0.65) % 7;
    const duration = 5 + (i % 6);
    return (
      <span
        key={i}
        className="sbc-sparkle"
        style={{
          left: `${left}%`,
          top: `${top}%`,
          width: `${size}px`,
          height: `${size}px`,
          animationDelay: `${delay}s`,
          animationDuration: `${duration}s`,
        }}
      />
    );
  });

  return (
    <div className="sbc-sparkle-field" aria-hidden="true">
      {dots}
    </div>
  );
}
