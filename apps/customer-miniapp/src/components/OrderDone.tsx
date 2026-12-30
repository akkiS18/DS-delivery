import { useState } from 'react';
import { RotateCw, Star } from 'lucide-react';
import { DishPic, FlowButton, FlowHead, FlowLink } from './Flow';
import { Icon } from './ui';
import { api, ApiError } from '../lib/api';
import { clock } from '../lib/format';
import { NOTE_MAX, RATING_REASONS, needsReasons, type ReasonCode } from '../lib/rating';
import { haptic } from '../lib/telegram';
import type { OrderView } from '../lib/types';
import { useApp } from '../state';
import { T, textOf } from '../i18n';

const WORDS = [T('Yomon'), T('Qoniqarsiz'), T('O‘rtacha'), T('Yaxshi'), T('A’lo')];

/** The last page: enjoy your meal, five stars on the page itself, and the same order again with one tap. */
export function OrderDone({ o, back, info, adopt, repeat, repeating }: {
  o: OrderView; back: () => void; info: React.ReactNode; adopt: (o: OrderView) => void; repeat: (() => void) | null; repeating: boolean;
}) {
  const t = textOf(o.restaurantKind);
  const { toast } = useApp();
  const [stars, setStars] = useState(o.rating?.stars ?? 0);
  const [reasons, setReasons] = useState<ReasonCode[]>(() => RATING_REASONS.map(r => r.code).filter(c => o.rating?.reasons?.includes(c)));
  const [note, setNote] = useState(o.rating?.note ?? '');
  const [busy, setBusy] = useState(false);
  const low = stars > 0 && needsReasons(stars);
  const pickup = o.deliveryMode === 'PICKUP';
  const when = o.deliveredAt ?? o.receivedAt;
  const changed = stars !== (o.rating?.stars ?? 0) || note.trim() !== (o.rating?.note ?? '') || (low && [...reasons].sort().join() !== [...(o.rating?.reasons ?? [])].sort().join());

  const save = async () => {
    if (busy || stars === 0) return;
    setBusy(true);
    try {
      const text = note.trim();
      adopt((await api.rateOrder(o.id, { stars, ...(low && reasons.length ? { reasons } : {}), ...(text ? { note: text } : {}), publicText: true })).order);
      haptic.success();
      toast(t('Bahoyingiz uchun rahmat'));
    } catch (e) {
      haptic.error();
      toast(e instanceof ApiError && e.code === 'BAHOLASH_MUDDATI_TUGADI' ? t('Baholash muddati tugagan') : t('Saqlab bo‘lmadi. Qayta urinib ko‘ring'));
    } finally { setBusy(false); }
  };

  return (
    <div className="flow">
      <FlowHead back={back} sub={`${o.restaurantName}, ${o.code}`} right={info} />
      <div className="odone">
        <DishPic className="odone-pic" url={o.items.find(i => i.imageUrl)?.imageUrl ?? o.restaurantImageUrl} name={o.items[0]?.name ?? o.restaurantName} width={640} />
        <h1>{t('Yoqimli ishtaha!')}</h1>
        {when && <p>{pickup ? t('{time} da olib ketildi', { time: clock(when) }) : o.deliveredAt ? t('{time} da yetkazildi', { time: clock(when) }) : t('{time} da oldingiz', { time: clock(when) })}</p>}
        {(o.canRate || o.rating) && (
          <section className="orate" aria-label={t('Taomni baholash')}>
            <h2>{t('{name} taomi qanday?', { name: o.restaurantName })}{stars > 0 && <span>{t(WORDS[stars - 1]!)}</span>}</h2>
            <div className="orate-stars" role="group" aria-label={t('Baho')}>
              {[1, 2, 3, 4, 5].map(n => (
                <button key={n} type="button" disabled={!o.canRate} aria-label={t('{n} yulduz', { n })} aria-pressed={n === stars} className={n <= stars ? 'on' : ''} onClick={() => { haptic.tap(); setStars(n); }}><Icon as={Star} size={44} /></button>
              ))}
            </div>
            {!o.canRate && o.rating?.note && <p>{o.rating.note}</p>}
            {o.canRate && stars > 0 && (<>
              {low && (
                <div className="orate-why" role="group" aria-label={t('Sabablar')}>
                  {RATING_REASONS.map(r => {
                    const on = reasons.includes(r.code);
                    return <button key={r.code} type="button" className={`fpill ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { haptic.tap(); setReasons(on ? reasons.filter(x => x !== r.code) : [...reasons, r.code]); }}>{t(r.label)}</button>;
                  })}
                </div>
              )}
              <input className="mapf-field" type="text" maxLength={NOTE_MAX} value={note} onChange={e => setNote(e.target.value)} placeholder={t('Izoh yozing')} aria-label={t('Sharhingiz (ixtiyoriy)')} />
              {note.trim() !== '' && <p className="orate-pub">{t('Sharhingizni boshqa mijozlar ham ko‘radi. Ismingiz va raqamingiz ko‘rsatilmaydi.')}</p>}
            </>)}
          </section>
        )}
      </div>
      <div className="ofoot">
        {o.canRate && stars > 0 && changed && <FlowButton label={t('Fikrni yuborish')} busy={busy} onClick={() => void save()} />}
        {repeat && <FlowLink icon={RotateCw} label={t('Shu buyurtmani takrorlash')} busy={repeating} onClick={repeat} />}
      </div>
    </div>
  );
}
