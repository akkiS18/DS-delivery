import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import { PickStars, ReviewSheet, type ReviewInput } from './ReviewSheet';
import { AverageStars } from './Stars';
import { Button, Sheet } from './ui';
import { api, ApiError } from '../lib/api';
import { haptic } from '../lib/telegram';
import { useApp } from '../state';
import { textOf } from '../i18n';
import type { PlaceKind } from '../lib/types';

const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();

/**
 * The rating line on a delivered order's card: "Restoran taomini baholang" with five tappable stars. A star opens the review form (2026-12-22: also for
 * 4-5 stars, so that a text can be added). After the 24 h window the given rating is shown but cannot be changed. Nothing here ever pops up on its own.
 */
export function RateRow({ orderId, kind, rating, canRate, onSaved }: { orderId: string; kind?: PlaceKind | undefined; rating: number | null; canRate: boolean; onSaved: () => void }) {
  const t = textOf(kind);
  const { toast } = useApp();
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState(false); // 1-3 stars: "write to the restaurant what happened"
  if (!canRate && rating === null) return null;

  const save = async (v: ReviewInput) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.rateOrder(orderId, { ...v, publicText: true });
      haptic.success();
      toast(t('Bahoyingiz uchun rahmat'));
      setPicked(null);
      onSaved();
      // Offered only when that restaurant can read and answer it; a failure here must not look like a failed rating.
      if (v.stars <= 3) api.feedback().then(f => setOffer(f.options.orders.some(o => o.id === orderId && !o.chatId)), () => undefined);
    } catch (e) {
      haptic.error();
      toast(e instanceof ApiError && e.code === 'BAHOLASH_MUDDATI_TUGADI' ? t('Baholash muddati tugagan') : t('Saqlab bo‘lmadi. Qayta urinib ko‘ring'));
      if (e instanceof ApiError && e.status === 409) { setPicked(null); onSaved(); }
    } finally { setBusy(false); }
  };

  return (
    <div className="raterow" onClick={stop} onKeyDown={stop} role="group" aria-label={t('Taomni baholash')}>
      {rating === null
        ? <><div className="rate-title">{t('Restoran taomini baholang')}</div><PickStars value={0} onPick={setPicked} label={t('Taomni baholang')} /></>
        : (
          <div className="row between">
            <span className="rate-title">{t('Bahongiz')}</span>
            {canRate ? <PickStars value={rating} onPick={setPicked} label={t('Bahoni o‘zgartirish')} /> : <AverageStars avg={rating} size={18} />}
          </div>
        )}
      {offer && (
        <Sheet title={t('Bahoyingiz qabul qilindi')} onClose={() => setOffer(false)}>
          <p className="sub">{t('Nima bo‘lganini restoranga yozasizmi? Ular shu yerda javob beradi.')}</p>
          <div className="stack">
            <Button onClick={() => { setOffer(false); window.location.hash = `#/feedback/order/${orderId}`; }}>{t('Restoranga yozish')}</Button>
            <Button variant="ghost" onClick={() => setOffer(false)}>{t('Kerak emas')}</Button>
          </div>
        </Sheet>
      )}
      {picked !== null && <ReviewSheet title={t('Taom yoqdimi?')} start={{ stars: picked }} busy={busy} onSave={v => void save(v)} onClose={() => setPicked(null)} />}
    </div>
  );
}
