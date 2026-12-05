import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';

interface SeasonalGreetingModalProps {
  onBookNow: () => void;
}

const SEASONAL_COPY = {
  christmas: {
    eyebrow: '✦ SEASON’S GREETINGS ✦',
    title: 'Merry Christmas from StyledByC',
    message:
      'Wishing you a Merry Christmas and a radiant festive season. Thank you for trusting us with your brows all year—December appointments are filling quickly, so secure your holiday session early.',
    primaryCta: 'Book Your December Slot',
    secondaryCta: 'Continue to Site',
  },
  newyear: {
    eyebrow: '✦ HAPPY NEW YEAR ✦',
    title: 'Welcome to a Glowing New Year',
    message:
      'Happy New Year from StyledByC Brow Atelier! Start the year with effortless, sculpted brows. Reserve your January appointment now to lock in your preferred date and time.',
    primaryCta: 'Book Your New Year Slot',
    secondaryCta: 'Explore Site',
  },
} as const;

export const SeasonalGreetingModal: React.FC<SeasonalGreetingModalProps> = ({ onBookNow }) => {
  const { season } = useSeasonalTheme();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (season === 'none') {
      setIsOpen(false);
      return;
    }

    const storageKey = `styledbyc_greeting_seen_${season}`;
    const alreadySeen = sessionStorage.getItem(storageKey);

    if (!alreadySeen) {
      const timer = window.setTimeout(() => {
        setIsOpen(true);
        sessionStorage.setItem(storageKey, 'true');
      }, 600);
      return () => window.clearTimeout(timer);
    }
  }, [season]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (season === 'none' || !isOpen) return null;

  const content = SEASONAL_COPY[season];

  const handleBookingClick = () => {
    setIsOpen(false);
    onBookNow();
    navigate('/book');
  };

  return (
    <div className="sbc-modal-backdrop" onClick={() => setIsOpen(false)} role="presentation">
      <div
        className="sbc-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sbc-seasonal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="sbc-modal-close"
          onClick={() => setIsOpen(false)}
          aria-label="Close seasonal greeting"
        >
          ×
        </button>

        <span className="sbc-modal-eyebrow">{content.eyebrow}</span>
        <h2 id="sbc-seasonal-title" className="sbc-modal-title">
          {content.title}
        </h2>
        <p className="sbc-modal-body">{content.message}</p>

        <div className="sbc-modal-actions">
          <button type="button" className="sbc-btn-primary" onClick={handleBookingClick}>
            {content.primaryCta}
          </button>
          <button type="button" className="sbc-btn-secondary" onClick={() => setIsOpen(false)}>
            {content.secondaryCta}
          </button>
        </div>
      </div>
    </div>
  );
};
