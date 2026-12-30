import { useEffect, useState } from 'react';
import { FlowButton, FlowLink, FlowSheet } from './Flow';
import { api } from '../lib/api';
import { cancelReasons, type CancelAnswer, type CancelOffers, type CancelReason } from '../lib/cancelReasons';
import { som } from '../lib/format';
import { haptic } from '../lib/telegram';
import type { OrderView } from '../lib/types';
import { textOf } from '../i18n';

/** A sum inside a sentence: never broken in the middle of its number. */
const sum = (n: number) => som(n).replace(/ /g, '\u00a0');

/** What the customer does instead of cancelling. */
export type CancelWay = 'CASH' | 'PICKUP' | 'BASKET';

/**
 * "Nega bekor qilyapsiz?" (mockup approved by the owner 2026-12-25), for an order that is not paid yet. Each answer may bring its own way out; the red
 * link at the bottom always cancels, with or without an answer. A way out is shown only when the server says it is possible right now.
 */
export function CancelSheet({ o, busy, canBasket, onClose, onCancel, onWay }: {
  o: OrderView; /** What is running now: every button waits for it. */ busy: 'cancel' | CancelWay | null; canBasket: boolean;
  onClose: () => void; onCancel: (answer: CancelAnswer) => void; onWay: (way: CancelWay) => void;
}) {
  const t = textOf(o.restaurantKind);
  const [picked, setPicked] = useState<CancelReason | null>(null);
  const [note, setNote] = useState('');
  const [offers, setOffers] = useState<CancelOffers | null>(null); // null while loading, or when it could not be loaded: the answers work without it
  useEffect(() => {
    const ac = new AbortController();
    api.cancelOffers(o.id, ac.signal).then(setOffers, () => undefined);
    return () => ac.abort();
  }, [o.id]);

  const cash = o.payment?.method === 'CASH';
  const way = (w: CancelWay, text: string, label: string) => ({ text, action: <FlowButton label={label} busy={busy === w} disabled={busy !== null} onClick={() => onWay(w)} /> });
  const offerOf = (r: CancelReason) => {
    if (r === 'CARD_PROBLEM' && offers?.cash) return way('CASH', t('Naqd ham bo‘ladi: {sum}ni taomni olganda berasiz.', { sum: sum(offers.cash.dueSom) }), t('Naqd to‘layman'));
    if (r === 'COURIER_PRICE' && offers?.pickup) return way('PICKUP', t('O‘zingiz olib ketsangiz, yo‘l haqi yo‘q. {sum} tejaysiz.', { sum: sum(offers.pickup.saveSom) }), t('O‘zim olib ketaman'));
    if (r === 'CHANGE_DISHES' && canBasket) return way('BASKET', t('Taomlaringiz savatga qaytadi. O‘zgartirib, qayta yuborasiz.'), t('Savatga qaytarish'));
    if (r === 'RESTAURANT_SILENT' && o.restaurantPhone) {
      return { text: t('Restoranga qo‘ng‘iroq qilsangiz, tezroq javob beradi.'), action: <a className="fbtn go" href={`tel:${o.restaurantPhone.replace(/[^\d+]/g, '')}`} onClick={() => haptic.tap()}>{t('Restoranga qo‘ng‘iroq')}</a> };
    }
    return null;
  };

  return (
    <FlowSheet title={t('Nega bekor qilyapsiz?')} onClose={onClose}>
      <p className="fsheet-p cwhy-sub">{cash ? t('Taom hali tayyorlanmadi, hech narsa to‘lamaysiz.') : t('Pul o‘tkazgan bo‘lsangiz, bekor qilmang.')}</p>
      <div className="cwhy">
        {cancelReasons(o).map(r => {
          const on = r.code === picked;
          const offer = on ? offerOf(r.code) : null;
          return (
            <div key={r.code} className={on ? 'on' : ''}>
              <button type="button" className="cwhy-row" aria-pressed={on} disabled={busy !== null} onClick={() => { haptic.tap(); setPicked(r.code); }}>
                <span>{t(r.label)}</span><span className="cwhy-dot" aria-hidden />
              </button>
              {offer && <div className="cwhy-offer"><p>{offer.text}</p>{offer.action}</div>}
              {on && r.code === 'OTHER' && (
                <div className="cwhy-offer">
                  <textarea rows={2} maxLength={200} value={note} aria-label={t('Sababni yozing')} placeholder={t('Qisqacha yozing (shart emas)')} onChange={e => setNote(e.target.value)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="fsheet-acts">
        <FlowButton tone="wait" label={t('Yo‘q, bekor qilmayman')} disabled={busy !== null} onClick={onClose} />
        <FlowLink bad label={picked ? t('Buyurtmani bekor qilish') : t('Javobsiz bekor qilish')} busy={busy !== null}
          onClick={() => onCancel(picked ? { reasonCode: picked, ...(picked === 'OTHER' && note.trim() ? { note: note.trim() } : {}) } : null)} />
      </div>
    </FlowSheet>
  );
}
