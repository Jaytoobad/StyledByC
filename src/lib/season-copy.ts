import type { SeasonMode, SeasonPhase } from './season';

/**
 * All seasonal wording lives here so it is easy to edit in one place.
 * Nothing in this copy promises prices, offers or availability.
 */

export interface SeasonCopyInput {
  season: Exclude<SeasonMode, 'none'>;
  phase: SeasonPhase;
  daysUntilChristmas: number;
  newYear: number;
}

export interface SeasonCopy {
  bannerText: string;
  bannerCta: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  body: string;
  pill: string;
  primaryCta: string;
  secondaryCta: string;
}

function countdownPill(days: number): string {
  if (days <= 0) return 'Christmas Day';
  if (days === 1) return 'Christmas Eve';
  return `${days} days to Christmas`;
}

export function getSeasonCopy(input: SeasonCopyInput): SeasonCopy {
  if (input.season === 'newyear') {
    return {
      bannerText: `Happy New Year ${input.newYear} from StyledByC`,
      bannerCta: 'Book your visit',
      eyebrow: 'Happy New Year',
      title: 'Happy New Year',
      subtitle: 'from all of us at StyledByC',
      body: 'Thank you for being part of StyledByC. Start the year feeling like yourself — request your appointment whenever you’re ready.',
      pill: `Cheers to ${input.newYear}`,
      primaryCta: 'Book your New Year appointment',
      secondaryCta: 'Continue to the site',
    };
  }

  if (input.phase === 'after') {
    return {
      bannerText: 'Wishing you a joyful end to the year — from all of us at StyledByC',
      bannerCta: 'Book your visit',
      eyebrow: 'Season’s Greetings',
      title: 'Happy Holidays',
      subtitle: 'from all of us at StyledByC',
      body: 'As the year draws to a close, thank you for being part of StyledByC. We’re wishing you a bright finish to the year and a beautiful start to the next.',
      pill: 'Wishing you a joyful year-end',
      primaryCta: 'Book your appointment',
      secondaryCta: 'Continue to the site',
    };
  }

  return {
    bannerText:
      input.phase === 'day'
        ? 'Merry Christmas from all of us at StyledByC'
        : 'Merry Christmas from StyledByC — wishing you a joyful festive season',
    bannerCta: 'Book your visit',
    eyebrow: 'Season’s Greetings',
    title: 'Merry Christmas',
    subtitle: 'from all of us at StyledByC',
    body: 'Thank you for trusting us with your brows this year. However you’re celebrating, we hope the season is warm, bright and beautifully unhurried.',
    pill: input.phase === 'day' ? 'Christmas Day' : countdownPill(input.daysUntilChristmas),
    primaryCta: 'Book your festive appointment',
    secondaryCta: 'Continue to the site',
  };
}
