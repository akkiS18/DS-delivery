import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Clock3, Plus, Star, UtensilsCrossed } from 'lucide-react';
import { PriceTag } from '../components/FeeProgress';
import { RestaurantPhoto } from '../components/RestaurantPhoto';
import { MenuCategoriesSkeleton, MenuDishesSkeleton } from '../components/Skeletons';
import { SmoothImage } from '../components/SmoothImage';
import { AverageStars, RatingLine } from '../components/Stars';
import { Button, Empty, ErrorBox, Icon, Qty, Sheet } from '../components/ui';
import { api } from '../lib/api';
import { cartBase, catalogAction, qtyOf } from '../lib/cart';
import { CATEGORY_ART, PROMO_COLORS, cardColors, categoryArtKey, type ArtKey } from '../lib/categoryArt';
import { FLAT_PRICING, referenceUnitPrice, unitPrice } from '../lib/fee';
import { openUntilText, opensText, pauseReasonText, som } from '../lib/format';
import { mediaUrl } from '../lib/platform';
import { dayText } from '../lib/history';
import { ratingParts, ratingText } from '../lib/rating';
import type { Route } from '../lib/router';
import { confirmDialog, haptic } from '../lib/telegram';
import { fromText, menuStartsAt, onSaleFirst, saleBadge } from '../lib/saleHours';
import type { MenuResponse, Product } from '../lib/types';
import { useApp, useLoad } from '../state';
import { WeightSheet, weightText } from '../components/WeightSheet';
import { firstWeight, looseName } from '../lib/weight';
import { t, textOf } from '../i18n';

/** What the menu says under a dish about its packaging: one per unit, or (sizes) which container holds how many - the app adds them itself. */
function packagingNote(p: NonNullable<Product['packaging']>): string {
  if (!p.sizes?.length) return t('+ {name} {sum} (har bir dona uchun)', { name: p.name.toLowerCase(), sum: som(p.priceSom) });
  const list = [...p.sizes].sort((a, b) => a.capacity - b.capacity).map(s => t('{n} tagacha — {sum}', { n: String(s.capacity), sum: som(s.priceSom) })).join(', ');
  return t('+ soboy idish avtomatik qo‘shiladi: {list}', { list });
}

/** The group of dishes that has no category (shown as its own card in the grid). */
export const OTHER_CATEGORY = 'other';
/** The virtual first group of a restaurant that has a 1+1 offer on (owner decision 2026-11-01): the offer's dishes, whatever category they sit in. */
export const PROMO_CATEGORY = 'promo';
/** A restaurant's own group of special offers ("AKSIYA"): without a photo it gets a discount badge instead of the first letter. */
export const isDealGroup = (name: string): boolean => /^\s*(aksiya|акция|акции)/i.test(name);

export function Menu({ id, cat, go }: { id: string; cat?: string; go?: (r: Route, o?: { replace?: boolean }) => void }) {
  const { cart, dispatch, toast } = useApp();
  const { data: loaded, error, loading, reload } = useLoad(signal => api.menu(id, signal), [id]);
  // A dish that starts at 11:00 lights up at 11:00 on an open screen: the server says when the menu changes next. A refresh that fails keeps what is shown and tries again.
  const [fresh, setFresh] = useState<MenuResponse | null>(null);
  const data = fresh && loaded && fresh.restaurant.id === loaded.restaurant.id ? fresh : loaded;
  const shop = data?.restaurant.kind === 'SHOP';
  const t = textOf(data?.restaurant.kind);
  const [retry, setRetry] = useState(0);
  useEffect(() => { setFresh(null); }, [loaded]);
  useEffect(() => {
    const seconds = retry > 0 ? 30 : data?.nextChangeInSeconds;
    if (!seconds) return;
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      api.menu(id, ac.signal).then(m => { setFresh(m); setRetry(0); }, () => { if (!ac.signal.aborted) setRetry(n => n + 1); });
    }, Math.min(seconds + 1, 7 * 86_400 / 2) * 1000);
    return () => { window.clearTimeout(timer); ac.abort(); };
  }, [data, id, retry]);
  const [weighing, setWeighing] = useState<string | null>(null); // id of the weighed good whose amount is being picked
  const [detail, setDetail] = useState<string | null>(null); // id of the dish whose big card is open

  // The fee model is part of the menu: keep the cart pricing in step with what the server uses now.
  useEffect(() => { if (data?.pricing) dispatch({ type: 'pricing', pricing: data.pricing }); }, [data?.pricing, dispatch]);
  // ...and so are the restaurant's 1+1 offers and the packaging of each dish (the cart shows them as lines of their own).
  useEffect(() => {
    if (!data || cart.restaurantId !== data.restaurant.id) return;
    dispatch(catalogAction(data));
  }, [data, cart.restaurantId, dispatch]);
  const promoIds = useMemo(() => new Set((data?.promotions ?? []).flatMap(p => p.productIds)), [data]);

  // The menu opens on the categories (a grid with the restaurant's photos); a tap opens that category's dishes. The category is part of the route, so
  // the back button returns to the grid. Without categories (or with a single group) the dishes are shown directly.
  const groups = useMemo(() => {
    const products = data?.products ?? [];
    const named = (data?.categories ?? []).map(c => ({ id: c.id, name: c.name, imageUrl: c.imageUrl ?? null, count: products.filter(p => p.categoryId === c.id).length })).filter(g => g.count > 0);
    const known = new Set((data?.categories ?? []).map(c => c.id));
    const loose = products.filter(p => !p.categoryId || !known.has(p.categoryId)).length;
    const all = loose > 0 ? [...named, { id: OTHER_CATEGORY, name: named.length ? t('Boshqa taomlar') : t('Taomlar'), imageUrl: null, count: loose }] : named;
    const offered = products.filter(p => promoIds.has(p.id)).length;
    return offered > 0 ? [{ id: PROMO_CATEGORY, name: t('Chegirmalar'), imageUrl: null, count: offered }, ...all] : all;
  }, [data, promoIds, t]);
  const showGrid = groups.length > 1;
  const active = showGrid ? groups.find(g => g.id === cat) ?? null : null;
  const visible = useMemo(() => {
    const products = onSaleFirst(data?.products ?? []);
    if (!showGrid) return products;
    if (!active) return [];
    if (active.id === PROMO_CATEGORY) return products.filter(p => promoIds.has(p.id));
    const known = new Set((data?.categories ?? []).map(c => c.id));
    return active.id === OTHER_CATEGORY ? products.filter(p => !p.categoryId || !known.has(p.categoryId)) : products.filter(p => p.categoryId === active.id);
  }, [data, showGrid, active, promoIds]);

  if (loading && !data) return cat ? <MenuDishesSkeleton /> : <MenuCategoriesSkeleton />;
  if (error || !data) return <div className="page"><ErrorBox error={error} onRetry={reload} /></div>;
  const r = data.restaurant;
  const startsAt = r.isOpen ? menuStartsAt(data.products) : null;

  /** One place per order: a basket from somewhere else is emptied only with the customer's word. */
  const mayAdd = async (): Promise<boolean> => !(cart.restaurantId && cart.restaurantId !== r.id && cart.lines.length > 0)
    || confirmDialog(t('Savatda boshqa restorandan mahsulotlar bor. Savatni tozalab, bu restorandan boshlaymizmi?'));
  const add = async (p: Product) => {
    if (!r.isOpen || !p.isAvailable) return;
    if (p.weight) { setDetail(null); setWeighing(p.id); return; }
    if (!(await mayAdd())) return;
    dispatch({ type: 'add', restaurantId: r.id, restaurantName: r.name, restaurantKind: r.kind, product: { id: p.id, name: p.name, priceSom: p.priceSom, packaging: p.packaging ?? null, description: p.description, oldPriceSom: p.oldPriceSom ?? null, imageUrl: p.imageUrl ?? null } });
  };
  const inThisCart = cart.restaurantId === r.id;
  /** The piece of a weighed good that is in the basket now. */
  const pieceOf = (p: Product) => (inThisCart ? cart.lines.find(l => l.productId === p.id)?.weight : undefined);
  const pricing = data.pricing ?? cart.pricing ?? FLAT_PRICING;
  const base = inThisCart ? cartBase(cart) : 0;

  const stateLabel = r.isOpen ? openUntilText(r.closesAt) : r.closedReason === 'PAUSED' ? pauseReasonText(r) ?? t('Vaqtincha yopiq') : t('Yopiq');
  /** A group's picture: an offer badge, the drawing its name asks for, or (nothing fits) a plate of food; a shop gets its basket there. */
  const artOf = (g: { id: string; name: string }): ArtKey => {
    if (g.id === PROMO_CATEGORY) return 'oneplus';
    if (isDealGroup(g.name)) return 'promo';
    const key = g.id === OTHER_CATEGORY ? 'main' : categoryArtKey(g.name);
    return shop && (key === 'main' || key === 'dish') ? 'basket' : key;
  };
  const isRed = (g: { id: string; name: string; imageUrl: string | null }) => g.id === PROMO_CATEGORY || (!g.imageUrl && isDealGroup(g.name));
  const back = () => go?.({ name: 'home' });

  return (
    <>
      {!active ? (
        // Categories: the restaurant's logo, dimmed, behind its name; then one coloured card per group with a drawn food picture.
        <header className="rest-head">
          <div className={`rphoto ${r.isOpen ? '' : 'closed'}`} aria-hidden><RestaurantPhoto name={r.name} url={r.imageUrl} slot="cover" /></div>
          <span className="rest-head-dim" aria-hidden />
          <button type="button" className="round-back on-photo" onClick={back} aria-label={t('Ortga')}><Icon as={ChevronLeft} size={22} /></button>
          <div className="rest-head-info">
            <h1>{r.name}</h1>
            <div className="row" style={{ gap: 8 }}>
              <span className={`badge ${r.isOpen ? 'open' : 'closed'}`}>{stateLabel}</span>
            </div>
          </div>
        </header>
      ) : (
        // A group's dishes: a bar with the restaurant, and the other groups one tap away.
        <div className="menu-top">
          <header className="menu-top-row">
            <button type="button" className="round-back" onClick={() => go?.({ name: 'menu', id })} aria-label={t('Toifalar')}><Icon as={ChevronLeft} size={22} /></button>
            <div className="grow" style={{ minWidth: 0 }}>
              <h1 className="ellipsis">{r.name}</h1>
              <div className="menu-top-sub"><span>{stateLabel}</span>{ratingText(r.rating) && <><span aria-hidden>•</span><Icon as={Star} size={14} className="star on" /><b>{ratingText(r.rating)}</b></>}</div>
            </div>
          </header>
          <div className="cat-strip" role="tablist" aria-label={t('Toifalar')}>
            {groups.map(g => (
              <button key={g.id} type="button" role="tab" aria-selected={g.id === active.id} className={`pill ${g.id === active.id ? 'on' : ''} ${isRed(g) ? 'red' : ''}`}
                onClick={() => go?.({ name: 'menu', id, cat: g.id }, { replace: true })}>{g.name}</button>
            ))}
          </div>
        </div>
      )}
      <div className="page">
      {!r.isOpen && (
        <section className="closedcard" aria-label={t('Restoran hozir yopiq')}>
          <span className="closedcard-ico" aria-hidden><Icon as={Clock3} size={26} /></span>
          <div className="closedcard-text">
            <strong>{r.closedReason === 'HOURS' ? t('Restoran hozir yopiq') : pauseReasonText(r) ?? t('Vaqtincha yopiq')}</strong>
            <span>{r.closedReason === 'HOURS' ? `${opensText(r.opensNext)}.` : `${t('Restoran vaqtincha buyurtma qabul qilmayapti.')}${r.opensNext ? ` ${opensText(r.opensNext)}.` : ''}`} {t('Menyuni ko‘rishingiz mumkin.')}</span>
          </div>
        </section>
      )}
      {startsAt && (
        <section className="closedcard" role="status">
          <span className="closedcard-ico" aria-hidden><Icon as={Clock3} size={26} /></span>
          <div className="closedcard-text">
            <strong>{t('Hozircha taom yo‘q')}</strong>
            <span>{t('{from} boshlanadi.', { from: fromText(startsAt) })} {t('Menyuni ko‘rishingiz mumkin.')}</span>
          </div>
        </section>
      )}
      {!active && r.rating !== undefined && (
        // The reviews: numbers and the newest text; a tap opens all of them (and the form).
        <button type="button" className="card revcard" onClick={() => go?.({ name: 'reviews', id })}>
          <span className="revcard-top">
            {r.rating
              ? <><strong className="revcard-avg">{r.rating.avg.toFixed(1)}</strong><span className="revcard-mid"><AverageStars avg={r.rating.avg} /><span className="sub small">{ratingParts(r.rating)}</span></span></>
              : <span className="revcard-mid"><RatingLine rating={null} /><span className="sub small">{t('Birinchi bo‘lib fikringizni yozing.')}</span></span>}
            <span className="revcard-go">{t('Sharhlar')}<Icon as={ChevronRight} size={18} /></span>
          </span>
          {r.latestReview && <span className="revcard-last"><span className="revcard-note">“{r.latestReview.note}”</span><span className="sub small">{t('Mijoz')} • {dayText(r.latestReview.at, Date.now())}</span></span>}
        </button>
      )}
      {r.reservation && !active && (
        <button type="button" className="helpbar" onClick={() => go?.({ name: 'reserve', id })}><Icon as={CalendarClock} size={18} /><span>{t('Joy bron qilish • oldindan to‘lov {sum}', { sum: som(r.reservation.depositSom) })}</span><Icon as={ChevronRight} size={18} /></button>
      )}
      {showGrid && !active && (
        <>
          <h2 className="cats-title">{t('Nimani tanlaysiz?')}</h2>
          <div className="cat-cards" role="list" aria-label={t('Toifalar')}>
            {groups.map((g, i) => {
              // Offer groups are red with a badge; the others take the colours in turn and a picture chosen from their name.
              const promo = g.id === PROMO_CATEGORY || isDealGroup(g.name);
              const [c2, c] = promo ? PROMO_COLORS : cardColors(groups.slice(0, i).filter(x => x.id !== PROMO_CATEGORY && !isDealGroup(x.name)).length);
              return (
                <button key={g.id} type="button" role="listitem" className="cat-card" style={{ '--cc': c, '--cc2': c2 } as CSSProperties} onClick={() => go?.({ name: 'menu', id, cat: g.id })}>
                  <span className="cat-card-text">
                    <span className="cat-card-name">{g.name}</span>
                    <span className="cat-card-n">{t('{n} ta taom', { n: g.count })}</span>
                  </span>
                  <svg className="cat-card-art" viewBox="0 0 120 120" aria-hidden dangerouslySetInnerHTML={{ __html: CATEGORY_ART[artOf(g)] }} />
                </button>
              );
            })}
          </div>
        </>
      )}
      {showGrid && active && (
        <div className="row between cat-title-row">
          <h2>{active.name}</h2>
          <span className="sub small">{t('{n} ta taom', { n: active.count })}</span>
        </div>
      )}
      {(!showGrid || active) && visible.length === 0 && <Empty icon={<Icon as={UtensilsCrossed} size={44} />} title={t('Bu toifada mahsulot yo‘q')} />}
      {visible.map(p => {
        const q = inThisCart ? qtyOf(cart, p.id) : 0;
        const badge = saleBadge(p);
        const orderable = r.isOpen && p.isAvailable;
        // The price the dish has at the current basket (the first-rate price while the basket is empty); the earlier price is crossed out once it got cheaper.
        const first = referenceUnitPrice(p.priceSom, pricing);
        const unit = base > 0 ? unitPrice(p.priceSom, base, pricing) : first;
        const piece = pieceOf(p);
        return (
          <div key={p.id} className={`card product menu-dish ${p.isAvailable ? '' : 'muted'}`} onClick={() => setDetail(p.id)}>
            {p.imageUrl
              ? <SmoothImage className="img" src={mediaUrl(p.imageUrl, 320) ?? ''} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
              : shop
                // Most goods of a shop have no photo: the group's drawing stands in for it, not a fork and a knife.
                ? <div className="img" aria-hidden><svg className="img-art" viewBox="0 0 120 120" dangerouslySetInnerHTML={{ __html: CATEGORY_ART[active ? artOf(active) : 'basket'] }} /></div>
                : <div className="img" aria-hidden><Icon as={UtensilsCrossed} size={30} /></div>}
            <div className="grow stack" style={{ gap: 4 }}>
              <div className="bold"><button type="button" className="dishlink" onClick={e => { e.stopPropagation(); setDetail(p.id); }} aria-haspopup="dialog">{p.weight ? looseName(p.name) : p.name}</button>{promoIds.has(p.id) && <span className="badge promo-badge">1+1</span>}</div>
              {p.description && <div className="desc">{p.description}</div>}
              {p.packaging && <div className="sub small">{packagingNote(p.packaging)}</div>}
              {p.isAvailable && p.saleEndsAt && <div className="sale-ends"><Icon as={Clock3} size={13} />{t('{time} gacha', { time: p.saleEndsAt })}</div>}
              <div className="row between" style={{ marginTop: 'auto' }} onClick={e => e.stopPropagation()}>
                <PriceTag unitSom={unit} referenceSom={Math.max(first, unit, p.oldPriceSom && p.oldPriceSom > p.priceSom ? referenceUnitPrice(p.oldPriceSom, pricing) : 0)} per={p.weight ? t('kg') : undefined} />
                {badge ? <span className={`badge closed ${badge.later ? 'later' : ''}`}>{badge.later && <Icon as={Clock3} size={13} />}{badge.text}</span>
                  : piece ? <button type="button" className="wchip" aria-label={`${looseName(p.name)} — ${t('Miqdor')}`} onClick={() => { haptic.tap(); setWeighing(p.id); }}>{piece.by === 'g' ? weightText(piece.value) : som(piece.value)}</button>
                  : q > 0 ? <Qty value={q} onInc={() => dispatch({ type: 'inc', productId: p.id })} onDec={() => dispatch({ type: 'dec', productId: p.id })} />
                  : <button type="button" className="addfab" disabled={!orderable} aria-label={`${p.name} — ${t('Qo‘shish')}`} onClick={() => { haptic.tap(); void add(p); if (!r.isOpen) toast(t('Restoran hozir yopiq')); }}><Icon as={Plus} size={22} /></button>}
              </div>
            </div>
          </div>
        );
      })}
      </div>
      {weighing && (() => {
        const p = (data.products ?? []).find(x => x.id === weighing);
        if (!p?.weight) return null;
        const group = groups.find(g => g.id === p.categoryId);
        return (
          <WeightSheet name={p.name} start={{ ...(pieceOf(p) ?? firstWeight(p)), kgSom: p.priceSom, minGrams: p.weight.minGrams }} onClose={() => setWeighing(null)}
            picture={p.imageUrl ? <img className="wpic" src={mediaUrl(p.imageUrl, 160) ?? ''} alt="" referrerPolicy="no-referrer" /> : <span className="wpic" aria-hidden><svg viewBox="0 0 120 120" dangerouslySetInnerHTML={{ __html: CATEGORY_ART[group ? artOf(group) : 'basket'] }} /></span>}
            onDone={weight => {
              setWeighing(null);
              void mayAdd().then(ok => { if (ok) dispatch({ type: 'weigh', restaurantId: r.id, restaurantName: r.name, restaurantKind: r.kind, product: { id: p.id, name: p.name, packaging: p.packaging ?? null, description: p.description, imageUrl: p.imageUrl ?? null }, weight }); });
            }} />
        );
      })()}
      {detail && (() => {
        const p = (data.products ?? []).find(x => x.id === detail);
        if (!p) return null;
        const badge = saleBadge(p);
        const q = inThisCart ? qtyOf(cart, p.id) : 0;
        const orderable = r.isOpen && p.isAvailable;
        const first = referenceUnitPrice(p.priceSom, pricing);
        const unit = base > 0 ? unitPrice(p.priceSom, base, pricing) : first;
        return (
          <Sheet title={p.weight ? looseName(p.name) : p.name} onClose={() => setDetail(null)}>
            <div className="stack">
              {p.imageUrl && <SmoothImage className="dish-photo" src={mediaUrl(p.imageUrl, 720) ?? ''} alt="" referrerPolicy="no-referrer" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
              <div className="row between">
                <PriceTag unitSom={unit} referenceSom={Math.max(first, unit, p.oldPriceSom && p.oldPriceSom > p.priceSom ? referenceUnitPrice(p.oldPriceSom, pricing) : 0)} per={p.weight ? t('kg') : undefined} />
                {promoIds.has(p.id) && <span className="badge promo-badge">1+1</span>}
              </div>
              {p.description && <p className="dish-desc">{p.description}</p>}
              {p.packaging && <div className="dish-extra"><span>{packagingNote(p.packaging)}</span></div>}
              {badge ? <span className={`badge closed ${badge.later ? 'later' : ''}`}>{badge.later && <Icon as={Clock3} size={13} />}{badge.text}</span> : p.saleEndsAt && <div className="sale-ends"><Icon as={Clock3} size={13} />{t('{time} gacha', { time: p.saleEndsAt })}</div>}
              {p.isAvailable && !r.isOpen && <div className="banner warn" role="status">{t('Restoran hozir yopiq')}</div>}
              {q > 0 && !p.weight
                ? <div className="dish-actions"><Qty value={q} onInc={() => dispatch({ type: 'inc', productId: p.id })} onDec={() => dispatch({ type: 'dec', productId: p.id })} /><Button onClick={() => setDetail(null)}>{t('Tayyor')}</Button></div>
                : <Button disabled={!orderable} onClick={() => { void add(p); }}>{t('Savatga qo‘shish')}</Button>}
            </div>
          </Sheet>
        );
      })()}
    </>
  );
}
