import { useEffect, useMemo, useState } from 'react';
import { Car, ChevronLeft, Gift, ShoppingBasket } from 'lucide-react';
import { FeeProgress, PriceTag } from '../components/FeeProgress';
import { PlatformLine } from '../components/PriceLines';
import { Button, Empty, Icon, Qty, StickyAction } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { cartBase, cartView, catalogAction } from '../lib/cart';
import { describeCheckoutError } from '../lib/checkoutErrors';
import { lineCharge } from '../lib/fee';
import { opensText, som } from '../lib/format';
import { mediaUrl } from '../lib/platform';
import type { Route } from '../lib/router';
import type { CheckoutIssue, QuoteResponse } from '../lib/types';
import { useApp } from '../state';
import { t } from '../i18n';

export function Cart({ go }: { go: (r: Route) => void }) {
  const { cart, dispatch, toast } = useApp();
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [repriced, setRepriced] = useState<string[]>([]);

  // Server-side revalidation of availability, hours and CURRENT prices whenever the cart changes (debounced).
  const signature = cart.lines.map(l => `${l.productId}:${l.quantity}`).join(',');
  useEffect(() => {
    if (!cart.restaurantId || cart.lines.length === 0) { setQuote(null); return; }
    const ac = new AbortController();
    setChecking(true);
    const timer = window.setTimeout(() => {
      api.quote(cart.restaurantId!, cart.lines.map(l => ({ productId: l.productId, quantity: l.quantity })), ac.signal)
        .then(q => {
          setQuote(q); setError(null);
          if (q.pricing) dispatch({ type: 'pricing', pricing: q.pricing });
          // adopt the restaurant prices the server has now (the customer-facing price follows from them), and tell the customer what moved
          const baseOf = (sl: { unitSom: number; baseUnitSom?: number }) => sl.baseUnitSom ?? sl.unitSom;
          const moved = q.lines.filter(sl => !sl.free && !sl.packaging).filter(sl => { const l = cart.lines.find(x => x.productId === sl.productId); return l && l.priceSom !== baseOf(sl); });
          if (moved.length) {
            dispatch({ type: 'reprice', lines: moved.map(m => ({ productId: m.productId, unitSom: baseOf(m) })) });
            setRepriced(moved.map(m => m.name));
          }
        })
        .catch(e => { if ((e as { name?: string }).name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError(0, 'NETWORK')); })
        .finally(() => setChecking(false));
    }, 300);
    return () => { window.clearTimeout(timer); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, cart.restaurantId]);

  // A cart saved before dishes carried their description / earlier price: read them from the menu once (display only; nothing is charged from them).
  const needsDetails = cart.lines.some(l => l.description === undefined);
  useEffect(() => {
    if (!cart.restaurantId || !needsDetails) return;
    const ac = new AbortController();
    api.menu(cart.restaurantId, ac.signal).then(m => dispatch(catalogAction(m)), () => { /* the lines simply stay without a description */ });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.restaurantId, needsDetails]);

  const view = cartView(cart);
  const issues: CheckoutIssue[] = quote && !quote.ok ? quote.issues : [];
  const unavailable = useMemo(() => new Set(issues.flatMap(i => (i.kind === 'PRODUCT_UNAVAILABLE' ? [i.productId] : []))), [issues]);
  const closed = issues.find(i => i.kind === 'RESTAURANT_CLOSED' || i.kind === 'RESTAURANT_UNAVAILABLE');

  if (cart.lines.length === 0) {
    return <div className="page"><Empty icon={<Icon as={ShoppingBasket} size={44} />} title={t('Savat bo‘sh')} hint={t('Restoran menyusidan taom tanlang.')} action={<Button onClick={() => go({ name: 'home' })}>{t('Restoranlar')}</Button>} /></div>;
  }
  const blocked = unavailable.size > 0 || Boolean(closed) || !quote || !quote.ok || checking;

  return (
    <>
      <header className="screen-head">
        <button type="button" className="round-back" onClick={() => go(cart.restaurantId ? { name: 'menu', id: cart.restaurantId } : { name: 'home' })} aria-label={t('Ortga')}><Icon as={ChevronLeft} size={22} /></button>
        <div className="grow">
          <h1>{t('Savat')}</h1>
          <p className="sub small">{cart.restaurantName} • {t('{n} ta', { n: view.lines.reduce((n, l) => n + l.quantity, 0) })}</p>
        </div>
        <button type="button" className="textbtn bad" onClick={() => { dispatch({ type: 'clear' }); toast(t('Savat tozalandi')); go({ name: 'home' }); }}>{t('Tozalash')}</button>
      </header>
    <div className="page" style={{ paddingTop: 4 }}>
      {repriced.length > 0 && <div className="banner warn" role="alert">{t('Narx yangilandi: {names}. Yangi summani tekshiring.', { names: repriced.join(', ') })}</div>}
      {closed && <div className="banner bad" role="alert">{closed.kind === 'RESTAURANT_CLOSED' ? t('Restoran hozir yopiq. {opens}.', { opens: opensText(closed.opensNext) }) : t('Restoran hozir buyurtma qabul qilmayapti.')}</div>}
      {error && <div className="banner bad" role="alert">{describeCheckoutError(error).message}</div>}
      {view.lines.map(l => (
        <article key={l.productId} className={`cline ${unavailable.has(l.productId) ? 'muted' : ''}`}>
          <h2>{l.name}</h2>
          {l.description && <div className="sub small line-desc">{l.description}</div>}
          <div className="sub small"><PriceTag unitSom={l.unitSom} referenceSom={l.wasSom} />{unavailable.has(l.productId) ? ` • ${t('hozir mavjud emas')}` : ''}</div>
          {l.freeQty > 0 && <div className="row between free-row"><span className="row" style={{ gap: 6 }}><Icon as={Gift} size={16} />{t('{n} ta bepul (1+1 aksiya)', { n: l.freeQty })}</span><span className="mono"><span className="strike">{som(l.freeQty * l.priceSom)}</span> <b>0</b></span></div>}
          <div className="cline-foot">
            <span className="cline-sum">{som(l.subtotalSom)}</span>
            <Qty value={l.quantity} onInc={() => dispatch({ type: 'inc', productId: l.productId })} onDec={() => dispatch({ type: 'dec', productId: l.productId })} />
          </div>
          {unavailable.has(l.productId) && <div className="err">{t('Bu mahsulot mavjud emas — olib tashlang.')}</div>}
        </article>
      ))}
      {view.extras.map(x => (
        <div key={x.productId} className="card">
          <div className="row between" style={{ gap: 12 }}>
            {x.imageUrl && <img className="pack-icon" src={mediaUrl(x.imageUrl, 160) ?? ''} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
            <div className="grow">
              <div className="bold">{x.name}</div>
              {/* a container picked by size needs no explanation (owner 2026-11-28): only its price */}
              <div className="sub small">{som(x.unitSom)}{!x.sized && <> • {t('har bir taom uchun avtomatik')}</>}</div>
            </div>
            <div className="bold mono">{x.quantity} × = {som(x.subtotalSom)}</div>
          </div>
        </div>
      ))}
      <section className="receipt">
       <div className="receipt-top">
        <div className="row between"><span>{t('Taomlar')}</span><span className="bold mono">{som(quote?.ok ? quote.totalSom - lineCharge(view.pricing) : view.dishesSom)}</span></div>
        {view.savedSom > 0 && <div className="row between saved"><span>{t('Tejadingiz')}</span><span className="mono">−{som(view.savedSom)}</span></div>}
        {view.dealSavedSom > 0 && <div className="row between saved"><span>{t('Aksiya chegirmasi')}</span><span className="mono">−{som(view.dealSavedSom)}</span></div>}
        {view.promoSavedSom > 0 && <div className="row between saved"><span>{t('Aksiya (1+1)')}</span><span className="mono">−{som(view.promoSavedSom)}</span></div>}
        <PlatformLine pricing={view.pricing} />
        <FeeProgress base={cartBase(cart)} pricing={view.pricing} />
        {view.pricing.mode !== 'FLAT' && view.pricing.mode !== 'LINE' && <p className="sub small">{t('Narxlarga xizmat haqi kiritilgan.')}</p>}
       </div>
       <div className="receipt-notch" aria-hidden><i /></div>
       <div className="receipt-total"><span className="bold">{t('Jami (yetkazishdan tashqari)')}</span><span className="receipt-sum mono">{som(quote?.ok ? quote.totalSom : view.totalSom)}</span></div>
      </section>
      <section className="taxicard" aria-label={t('Kuryer haqi alohida')} role="note">
        <Icon as={Car} size={24} />
        <span>{t('Kuryer haqi alohida: taomni olgach, kuryerga o‘zingiz to‘laysiz.')}</span>
      </section>
      {unavailable.size > 0 && (
        <Button variant="secondary" onClick={() => dispatch({ type: 'drop', productIds: [...unavailable] })}>{t('Mavjud bo‘lmaganlarni olib tashlash')}</Button>
      )}
      {checking && <div className="sk-bar" style={{ width: '100%', height: 42, borderRadius: 14 }} aria-busy="true" aria-label={t('Yuklanmoqda')} />}
      <StickyAction hint={checking ? t('Narxlar tekshirilmoqda…') : blocked ? null : t('Keyingi qadam: manzil va to‘lov usuli')}>
        <Button disabled={blocked} onClick={() => { setRepriced([]); go({ name: 'checkout' }); }}><span className="btn-split"><span>{t('Rasmiylashtirish')}</span><span className="mono">{som(quote?.ok ? quote.totalSom : view.totalSom)}</span></span></Button>
      </StickyAction>
    </div>
    </>
  );
}
