import { useState } from 'react';
import { Star } from 'lucide-react';
import { Button, Icon, Sheet } from './ui';
import { NOTE_MAX, RATING_REASONS, needsReasons, type ReasonCode } from '../lib/rating';
import { haptic } from '../lib/telegram';
import { t } from '../i18n';

export interface ReviewInput { stars: number; reasons?: string[]; note?: string }

/** Tappable stars, 44 px each. */
export function PickStars({ value, onPick, label }: { value: number; onPick: (n: number) => void; label: string }) {
  return (
    <div className="stars" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" className="star-btn" aria-label={t('{n} yulduz', { n })} aria-pressed={n === value} onClick={() => { haptic.tap(); onPick(n); }}>
          <Icon as={Star} size={32} className={n <= value ? 'star on' : 'star'} />
        </button>
      ))}
    </div>
  );
}

/** One form for both ways to review: the restaurant's page (anybody) and a delivered order. Stars are required, the text is not. */
export function ReviewSheet({ title, sub, start, busy, onSave, onClose }: {
  title: string; sub?: string; start: { stars: number; reasons?: readonly string[]; note?: string | null }; busy: boolean; onSave: (v: ReviewInput) => void; onClose: () => void;
}) {
  const [stars, setStars] = useState(start.stars);
  const [reasons, setReasons] = useState<ReasonCode[]>(() => RATING_REASONS.map(r => r.code).filter(c => start.reasons?.includes(c)));
  const [note, setNote] = useState(start.note ?? '');
  const low = stars > 0 && needsReasons(stars);
  const save = (withText: boolean) => {
    const text = note.trim();
    onSave({ stars, ...(low && reasons.length ? { reasons } : {}), ...(withText && text ? { note: text } : {}) });
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        {sub && <p className="sub" style={{ marginTop: -8 }}>{sub}</p>}
        <PickStars value={stars} onPick={setStars} label={t('Baho')} />
        {low && (
          <div className="chips wrap" role="group" aria-label={t('Sabablar')}>
            {RATING_REASONS.map(r => (
              <button key={r.code} type="button" className={`chip ${reasons.includes(r.code) ? 'on' : ''}`} aria-pressed={reasons.includes(r.code)}
                onClick={() => setReasons(reasons.includes(r.code) ? reasons.filter(x => x !== r.code) : [...reasons, r.code])}>{t(r.label)}</button>
            ))}
          </div>
        )}
        <label className="bold small" htmlFor="review-note">{t('Sharhingiz (ixtiyoriy)')}</label>
        <textarea id="review-note" className="input" rows={3} maxLength={NOTE_MAX} value={note} placeholder={t('Masalan: mazali, xizmati yaxshi')} onChange={e => setNote(e.target.value)} />
        <p className="sub small">{t('Sharhingizni boshqa mijozlar ham ko‘radi. Ismingiz va raqamingiz ko‘rsatilmaydi.')}</p>
        <Button loading={busy} disabled={stars === 0} onClick={() => save(true)}>{stars === 0 ? t('Yulduzni tanlang') : t('Yuborish')}</Button>
        {note.trim() !== '' && <Button variant="secondary" disabled={busy || stars === 0} onClick={() => save(false)}>{t('Izohsiz yuborish')}</Button>}
      </div>
    </Sheet>
  );
}
