import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, MessageCircle, Star } from 'lucide-react';
import { ReviewSheet, type ReviewInput } from '../components/ReviewSheet';
import { ListCardsSkeleton } from '../components/Skeletons';
import { AverageStars } from '../components/Stars';
import { Button, Empty, ErrorBox, Icon, StickyAction } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { dayText } from '../lib/history';
import { RATING_REASONS } from '../lib/rating';
import type { Route } from '../lib/router';
import { haptic } from '../lib/telegram';
import type { Review, ReviewsResponse } from '../lib/types';
import { useApp, useLoad } from '../state';
import { t, T, textOf } from '../i18n';

const reasonLabel = (code: string): string | null => { const r = RATING_REASONS.find(x => x.code === code); return r ? t(r.label) : null; };

function ReviewCard({ r, nowMs }: { r: Review; nowMs: number }) {
  const reasons = r.reasons.map(reasonLabel).filter((x): x is string => x !== null);
  return (
    <article className="card review">
      <div className="row between"><AverageStars avg={r.stars} size={17} /><span className="sub small">{dayText(r.at, nowMs)}</span></div>
      <p className="review-text">{r.note}</p>
      {reasons.length > 0 && <div className="review-tags">{reasons.map(x => <span key={x} className="badge warn">{x}</span>)}</div>}
      <div className="row between sub small" style={{ gap: 8 }}><span>{[t('Mijoz'), r.dishes.join(', ')].filter(Boolean).join(' • ')}</span>{r.ordered && <span className="badge">{t('Buyurtma qilgan')}</span>}</div>
    </article>
  );
}

/** Everything customers wrote about one restaurant, and the button to add one's own (anybody may: also people who ate there without an order). */
export function Reviews({ id, go }: { id: string; go: (r: Route) => void }) {
  const { toast } = useApp();
  const { data: loaded, error, loading, reload } = useLoad(signal => api.reviews(id, undefined, signal), [id]);
  const [data, setData] = useState<ReviewsResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const nowMs = useRef(Date.now()).current;
  useEffect(() => { if (loaded) setData(loaded); }, [loaded]);
  const close = useCallback(() => setOpen(false), []);

  const head = (name?: string) => (
    <header className="screen-head">
      <button type="button" className="round-back" onClick={() => go({ name: 'menu', id })} aria-label={t('Ortga')}><Icon as={ChevronLeft} size={22} /></button>
      <div className="grow"><h1>{t('Sharhlar')}</h1>{name && <p className="sub small">{name}</p>}</div>
    </header>
  );
  if (loading && !data) return <>{head()}<div className="page"><ListCardsSkeleton n={3} /></div></>;
  if (!data) return <>{head()}<div className="page"><ErrorBox error={error} onRetry={reload} /></div></>;

  const save = async (v: ReviewInput) => {
    if (busy) return;
    setBusy(true);
    try {
      setData(await api.reviewRestaurant(id, v));
      haptic.success();
      toast(t('Bahoyingiz uchun rahmat'));
      setOpen(false);
    } catch (e) {
      haptic.error();
      toast(e instanceof ApiError && e.status === 429 ? t('Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring') : t('Saqlab bo‘lmadi. Qayta urinib ko‘ring'));
    } finally { setBusy(false); }
  };
  const loadMore = async () => {
    if (more || !data.nextCursor) return;
    setMore(true);
    try {
      const next = await api.reviews(id, data.nextCursor);
      setData(d => (d ? { ...d, items: [...d.items, ...next.items.filter(n => !d.items.some(x => x.id === n.id))], nextCursor: next.nextCursor } : next));
    } catch { toast(t('Internet aloqasi yo‘q yoki server javob bermadi. Aloqani tekshirib, qayta urinib ko‘ring.')); } finally { setMore(false); }
  };
  const { rating, mine } = data;

  return (
    <>
      {head(data.restaurant.name)}
      <div className="page" style={{ paddingTop: 4 }}>
        {rating && (
          <section className="card review-sum">
            <div className="review-avg"><strong>{rating.avg.toFixed(1)}</strong><AverageStars avg={rating.avg} size={15} /><span className="sub small">{t('{n} ta baho', { n: rating.count })}</span></div>
            <div className="review-bars">
              {([5, 4, 3, 2, 1] as const).map(n => (
                <div key={n} className="review-bar"><span>{n}</span><span className="review-bar-line"><span style={{ width: `${(data.stars[n] / rating.count) * 100}%` }} /></span><span>{data.stars[n]}</span></div>
              ))}
            </div>
          </section>
        )}
        <p className="sub small">{textOf(data.restaurant.kind)(T('Restoranda ovqatlangan yoki buyurtma qilgan har kim baho bera oladi.'))}</p>
        {data.items.length === 0
          ? <Empty icon={<Icon as={rating ? MessageCircle : Star} size={44} />} title={rating ? t('Hali yozma sharh yo‘q') : t('Hali baho yo‘q')} hint={t('Birinchi bo‘lib fikringizni yozing.')} />
          : <><h2 className="review-h">{t('{n} ta sharh', { n: rating?.reviews ?? data.items.length })}</h2>{data.items.map(r => <ReviewCard key={r.id} r={r} nowMs={nowMs} />)}</>}
        {data.nextCursor && <Button variant="secondary" loading={more} onClick={() => void loadMore()}>{t('Yana ko‘rsatish')}</Button>}
      </div>
      <StickyAction><Button onClick={() => setOpen(true)}><Icon as={MessageCircle} size={20} />{mine ? t('Sharhimni o‘zgartirish') : t('Baho va sharh qoldirish')}</Button></StickyAction>
      {open && <ReviewSheet title={t('{name} sizga yoqdimi?', { name: data.restaurant.name })} sub={t('Borgan yoki buyurtma qilgan bo‘lsangiz, baho bering')} start={mine ?? { stars: 0 }} busy={busy} onSave={v => void save(v)} onClose={close} />}
    </>
  );
}
