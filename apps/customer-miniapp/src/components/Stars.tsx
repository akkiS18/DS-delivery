import { Star } from 'lucide-react';
import { Icon } from './ui';
import { ratingParts } from '../lib/rating';
import type { Restaurant } from '../lib/types';
import { t } from '../i18n';

const FIVE = [1, 2, 3, 4, 5];

/** An average shown as stars, filled to the decimal (4.5 = four and a half). */
export function AverageStars({ avg, size = 16 }: { avg: number; size?: number }) {
  const row = (on: boolean) => FIVE.map(n => <Icon key={n} as={Star} size={size} className={on ? 'star on' : 'star'} />);
  return (
    <span className="avgstars" role="img" aria-label={t('{label}: {n} yulduz', { label: t('Baho'), n: avg.toFixed(1) })}>
      <span className="avgstars-off">{row(false)}</span>
      <span className="avgstars-on" style={{ width: `${Math.max(0, Math.min(100, (avg / 5) * 100))}%` }}>{row(true)}</span>
    </span>
  );
}

/** The rating line of a restaurant card: a star, "4.5 • 18 ta baho • 7 ta sharh", or "Hali baho yo‘q". */
export function RatingLine({ rating, size = 17 }: { rating: Restaurant['rating'] | undefined; size?: number }) {
  if (!rating) return <span className="rline"><Icon as={Star} size={size} className="star" />{t('Hali baho yo‘q')}</span>;
  return <span className="rline"><Icon as={Star} size={size} className="star on" /><b>{rating.avg.toFixed(1)}</b><span>• {ratingParts(rating)}</span></span>;
}
