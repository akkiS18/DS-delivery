import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CircleAlert, Clock, Minus, Plus, Trash2 } from 'lucide-react';
import { FeeProgress } from '../components/FeeProgress';
import { DishPic, FlowBar, FlowButton, FlowHead } from '../components/Flow';
import { Icon } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { cartBase, cartView, catalogAction, MAX_QTY } from '../lib/cart';
import { describeCheckoutError } from '../lib/checkoutErrors';
import { lineCharge } from '../lib/fee';
import { opensText, som } from '../lib/format';
import { cartSaleText } from '../lib/saleHours';
import { confirmDialog, haptic } from '../lib/telegram';
import type { Route } from '../lib/router';
import type { CheckoutIssue, QuoteResponse } from '../lib/types';
import { useApp } from '../state';
import { linesKey, MAX_GRAMS, orderItems, pieceGrams } from '../lib/weight';
import { WeightSheet, weightText } from '../components/WeightSheet';
import { textOf } from '../i18n';

/** A plate with a fork and a spoon: the empty basket. */
const Plate = () => (
  <svg width="190" height="150" viewBox="0 0 190 150" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="95" cy="75" r="56" /><circle cx="95" cy="75" r="34" opacity=".45" />
    <path d="M16 22v28c0 9 5 14 11 14s11-5 11-14V22M27 22v106" /><path d="M163 128V84M163 84c-9 0-14-12-14-30s6-32 14-32 14 14 14 32-5 30-14 30z" />
  </svg>
);

export function Cart({ go }: { go: (r: Route) => void }) {
  const { cart, dispatch, toast } = useApp();
  const t = textOf(cart.restaurantKind);
  const [weighing, setWeighing] = useState<string | null>(null); // the weighed good whose amount is being changed
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [tick, setTick] = useState(0);
  const [repriced, setRepriced] = useState<Array<{ id: string; name: string; was: number }>>([]); // `was` = the restaurant price the customer saw before

  // Server-side revalidation of availability, hours and CURRENT prices whenever the cart changes (debounced).
  const signature = linesKey(cart.lines);
  useEffect(() => {
    if (!cart.restaurantId || cart.lines.length === 0) { setQuote(null); return; }
    const ac = new AbortController();
    setChecking(true);
    const timer = window.setTimeout(() => {
      api.quote(cart.restaurantId!, orderItems(cart.lines), ac.signal)
        .then(q => {
          setQuote(q); setError(null);
          if (q.pricing) dispatch({ type: 'pricing', pricing: q.pricing });
          // adopt the restaurant prices the server has now (the customer-facing price follows from them), and tell the customer what moved
          const baseOf = (sl: { unitSom: number; baseUnitSom?: number }) => sl.baseUnitSom ?? sl.unitSom;
          const moved = q.lines.filter(sl => !sl.free && !sl.packaging).flatMap(sl => {
            const l = cart.lines.find(x => x.productId === sl.productId);
            return l && (l.priceSom !== baseOf(sl) || (l.weight && sl.kgSom && l.weight.kgSom !== sl.kgSom)) ? [{ id: sl.productId, name: l.name, was: l.priceSom, now: baseOf(sl), kgSom: sl.kgSom }] : [];
          });
          if (moved.length) {
            dispatch({ type: 'reprice', lines: moved.map(m => ({ productId: m.id, unitSom: m.now, kgSom: m.kgSom })) });
            setRepriced(moved.filter(m => m.was !== m.now)); // for a named sum only the grams changed
          }
        })
        .catch(e => { if ((e as { name?: string }).name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError(0, 'NETWORK')); })
        .finally(() => { if (!ac.signal.aborted) setChecking(false); });
    }, 300);
    return () => { window.clearTimeout(timer); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, cart.restaurantId, tick]);

  // A cart saved before dishes carried their picture: read it from the menu once (display only; nothing is charged from it).
  const needsDetails = cart.lines.some(l => l.imageUrl === undefined);
  useEffect(() => {
    if (!cart.restaurantId || !needsDetails) return;
    const ac = new AbortController();
    api.menu(cart.restaurantId, ac.signal).then(m => dispatch(catalogAction(m)), () => { /* the lines simply stay without a picture */ });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.restaurantId, needsDetails]);

  const view = cartView(cart);
  const issues: CheckoutIssue[] = quote && !quote.ok ? quote.issues : [];
  const unavailable = useMemo(() => new Map(issues.flatMap(i => (i.kind === 'PRODUCT_UNAVAILABLE' ? [[i.productId, i] as const] : []))), [issues]);
  const closed = issues.find(i => i.kind === 'RESTAURANT_CLOSED' || i.kind === 'RESTAURANT_UNAVAILABLE');
  const back = () => go(cart.restaurantId ? { name: 'menu', id: cart.restaurantId } : { name: 'home' });

  if (cart.lines.length === 0) {
    return (
      <div className="flow">
        <FlowHead back={() => go({ name: 'home' })} />
        <div className="fempty">
          <Plate />
          <h2>{t('Savat bo‘sh')}</h2>
          <p>{t('Restoran menyusidan taom tanlang')}</p>
        </div>
        <div style={{ padding: '0 20px calc(20px + var(--safe-bottom))' }}><FlowButton label={t('Restoranlarni ko‘rish')} onClick={() => go({ name: 'home' })} /></div>
      </div>
    );
  }

  // Everything that can be bought is worth this much: what the button offers when some dishes ran out.
  const rest = cart.lines.filter(l => !unavailable.has(l.productId));
  const restSom = unavailable.size > 0 && rest.length > 0 ? cartView({ ...cart, lines: rest }).totalSom : 0;
  const total = quote?.ok && !checking ? quote.totalSom : view.totalSom;
  const line = lineCharge(view.pricing);
  const packs = view.extras.reduce((n, x) => n + x.subtotalSom, 0);
  const drop = (ids: string[]) => { setRepriced([]); dispatch({ type: 'drop', productIds: ids }); };
  const clear = async () => {
    if (!(await confirmDialog(t('Savatni tozalaymizmi?')))) return;
    dispatch({ type: 'clear' }); toast(t('Savat tozalandi')); go({ name: 'home' });
  };

  return (
    <div className="flow with-bar">
      <FlowHead back={back} title={t('Savat')} sub={cart.restaurantName ?? ''}
        right={<button type="button" onClick={() => void clear()} aria-label={t('Tozalash')} style={{ color: 'var(--f-soft)' }}><Icon as={Trash2} size={21} /></button>} />

      {closed && (
        <div className="fnote co-note" role="alert"><Icon as={Clock} size={22} /><div>
          <b>{closed.kind === 'RESTAURANT_CLOSED' ? t('{name} hozir yopiq', { name: cart.restaurantName ?? '' }) : t('{name} hozir buyurtma olmayapti', { name: cart.restaurantName ?? '' })}</b>
          {closed.kind === 'RESTAURANT_CLOSED' && closed.opensNext ? `${opensText(closed.opensNext)}. ` : ''}{t('Savatingiz saqlanib turadi.')}
        </div></div>
      )}
      {repriced.length > 0 && !closed && (
        <div className="fnote co-note" role="alert"><Icon as={CircleAlert} size={22} /><div>{t('{names}: narx o‘zgardi. Yangi summani ko‘rib oling.', { names: repriced.map(r => r.name).join(', ') })}</div></div>
      )}
      {error && (
        <div className="fnote bad co-note" role="alert"><Icon as={CircleAlert} size={22} /><div>
          {error.code === 'NETWORK' ? t('Internet yo‘q. Aloqa tiklangach qayta urinib ko‘ring.') : describeCheckoutError(error, cart.restaurantKind).message}
          <button type="button" className="flink" onClick={() => { setError(null); setTick(n => n + 1); }}>{t('Qayta urinish')}</button>
        </div></div>
      )}

      <div className="clist">
        {view.lines.map(l => {
          const src = cart.lines.find(c => c.productId === l.productId);
          const off = unavailable.get(l.productId);
          const was = repriced.find(r => r.id === l.productId)?.was;
          return (
            <article key={l.productId} className={`citem ${off ? 'off' : ''}`}>
              <DishPic url={src?.imageUrl} name={l.name} />
              <div className="citem-body">
                <h2>{l.name}</h2>
                {off
                  ? <>
                      <p className="citem-note bad">{off.saleNote === 'LATER' && off.saleNext ? cartSaleText(off) : t('Hozir yo‘q')}</p>
                      <div><button type="button" className="fpill" onClick={() => { haptic.tap(); drop([l.productId]); }}>{t('Olib tashlash')}</button></div>
                    </>
                  : <>
                      {l.freeQty > 0 && <p className="citem-note free">{t('{n} ta bepul (1+1 aksiya)', { n: l.freeQty })}</p>}
                      <div className="citem-foot">
                        <span className="citem-sum mono">{was !== undefined && was !== l.priceSom && <s>{som(was * l.quantity)}</s>}{l.weight?.by === 's' ? t('{weight} atrofida', { weight: weightText(pieceGrams(l.weight)) }) : som(l.subtotalSom)}</span>
                        <div className={`fstep ${l.weight ? 'weighed' : ''}`} role="group" aria-label={t('Miqdor')}>
                          <button type="button" aria-label={t('Kamaytirish')} onClick={() => { haptic.tap(); dispatch({ type: 'dec', productId: l.productId }); }}><Icon as={Minus} size={18} /></button>
                          {l.weight
                            ? <button type="button" className="fstep-w" aria-haspopup="dialog" onClick={() => { haptic.tap(); setWeighing(l.productId); }}>{l.weight.by === 'g' ? weightText(l.weight.value) : som(l.weight.value)}</button>
                            : <span className="mono" aria-live="polite">{l.quantity}</span>}
                          <button type="button" aria-label={t('Ko‘paytirish')} disabled={l.weight ? pieceGrams(l.weight) >= MAX_GRAMS : l.quantity >= MAX_QTY} onClick={() => { haptic.tap(); dispatch({ type: 'inc', productId: l.productId }); }}><Icon as={Plus} size={18} /></button>
                        </div>
                      </div>
                    </>}
              </div>
            </article>
          );
        })}
        <button type="button" className="cmore" onClick={() => { haptic.tap(); back(); }}><Icon as={Plus} size={20} />{t('Yana taom qo‘shish')}</button>
      </div>

      {/* Only what is really added to the price, so that the sum below always adds up. */}
      {(packs > 0 || line > 0) && (
        <dl className="csums">
          <div><dt>{t('Taomlar')}</dt><dd className="mono">{som(total - packs - line)}</dd></div>
          {view.extras.map(x => <div key={x.productId}><dt>{x.name}, {t('{n} ta', { n: x.quantity })}</dt><dd className="mono">{som(x.subtotalSom)}</dd></div>)}
          {line > 0 && <div><dt>{t('Platforma xizmati')}</dt><dd className="mono">{som(line)}</dd></div>}
        </dl>
      )}
      <div style={{ padding: '12px 20px 0' }}><FeeProgress base={cartBase(cart)} pricing={view.pricing} /></div>

      {(() => {
        const l = weighing === null ? undefined : cart.lines.find(x => x.productId === weighing);
        if (!l?.weight || !cart.restaurantId) return null;
        return <WeightSheet name={l.name} start={l.weight} picture={<DishPic className="wpic" url={l.imageUrl} name={l.name} />} onClose={() => setWeighing(null)}
          onDone={weight => { setWeighing(null); dispatch({ type: 'weigh', restaurantId: cart.restaurantId!, restaurantName: cart.restaurantName ?? '', restaurantKind: cart.restaurantKind, product: { id: l.productId, name: l.name, packaging: l.packaging ?? null, description: l.description ?? null, imageUrl: l.imageUrl ?? null }, weight }); }} />;
      })()}
      <FlowBar raised>
        {closed ? <FlowButton tone="wait" disabled label={closed.kind === 'RESTAURANT_CLOSED' && closed.opensNext ? opensText(closed.opensNext) : t('Hozir buyurtma olinmaydi')} />
          : unavailable.size > 0
            ? rest.length > 0
              ? <FlowButton label={t('Yo‘q taomlarsiz davom etish')} sum={som(restSom)} onClick={() => drop([...unavailable.keys()])} />
              : <FlowButton label={t('Boshqa taom tanlash')} onClick={() => { drop([...unavailable.keys()]); back(); }} />
            : (
              <div className="cartbar-row">
                <div className="cartbar-total"><small>{t('Jami')}</small><b className="mono">{som(total)}</b></div>
                <FlowButton iconEnd={ArrowRight} label={t('Davom etish')} busy={checking} disabled={!quote || !quote.ok} onClick={() => { setRepriced([]); go({ name: 'checkout' }); }} />
              </div>
            )}
      </FlowBar>
    </div>
  );
}
