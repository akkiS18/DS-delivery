import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Ban, Bike, Check, ChefHat, CircleDollarSign, Clock, Copy, CreditCard, Footprints, HeartHandshake, House, Map as MapIcon, MessageCircle, Navigation, PackageCheck, Pencil, Phone, PhoneCall, ReceiptText, Search, ShoppingBag, Timer, TimerOff, type LucideIcon } from 'lucide-react';
import { ErrorBox, Icon } from '../components/ui';
import { DishPic, FlowButton, FlowHead, FlowLink, FlowQuick, FlowSheet, GreenScreen, IconArt, RingArt } from '../components/Flow';
import { OrderDone } from '../components/OrderDone';
import { ShortageEdit } from '../components/ShortageEdit';
import { OrderInfoSheet } from '../components/OrderInfoSheet';
import { CancelSheet, type CancelWay } from '../components/CancelSheet';
import type { CancelAnswer } from '../lib/cancelReasons';
import { OrderDetailSkeleton } from '../components/Skeletons';
import { groupCard } from '../components/PayCard';
import { api, ApiError } from '../lib/api';
import { describeCheckoutError } from '../lib/checkoutErrors';
import { clock, som } from '../lib/format';
import { openMapPoint } from '../lib/mapLink';
import { anchorOf, closeReasonText, paymentRemainingSeconds, pollIntervalMs, shouldAnnouncePaid, type Anchor } from '../lib/order';
import { addressChangeText, doorPay } from '../lib/deliveryFare';
import { flowSteps, orderFace, type FlowStepKey, type OrderFace } from '../lib/orderFace';
import { enableOrderPush } from '../lib/push';
import { isAndroidApp } from '../lib/platform';
import { troubleHint } from '../lib/support';
import { confirmDialog, haptic } from '../lib/telegram';
import type { Route } from '../lib/router';
import type { CustomerStage, OrderView } from '../lib/types';
import { canReorder, useReorder } from '../lib/useReorder';
import { useApp, useNow } from '../state';
import { t, T, textOf } from '../i18n';

// The map library is large: it comes only with an order that is really on its way.
const WayMap = lazy(() => import('../components/WayMap'));
const CourierLiveCard = lazy(() => import('../components/CourierLiveCard').then(m => ({ default: m.CourierLiveCard })));

const STEP: Record<FlowStepKey, { icon: LucideIcon; label: string }> = {
  PAY: { icon: CreditCard, label: T('To‘lov') }, COOK: { icon: ChefHat, label: T('Oshxona') }, ROAD: { icon: Bike, label: T('Yo‘l') }, HOME: { icon: House, label: T('Uy') },
};
/** The last two minutes of the payment window are shown in red. */
const LITTLE_TIME_S = 120;
const pad = (n: number) => String(n).padStart(2, '0');
const timerText = (s: number) => `${pad(Math.floor(Math.max(0, s) / 60))}:${pad(Math.max(0, s) % 60)}`;
const tel = (phone: string | null | undefined) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined);

/** The paper bag at the door. */
const Bag = () => (
  <svg className="obag" aria-hidden viewBox="0 0 250 270"><path d="M84 64c0-60 82-60 82 0" fill="none" stroke="#8a5f2c" strokeWidth="9" strokeLinecap="round" /><path d="M34 62h182l16 190a14 14 0 0 1-14 15H32a14 14 0 0 1-14-15z" fill="#d6a765" /><path d="M34 62h182l4 44H30z" fill="#c4924e" /><path d="M216 62l16 190a14 14 0 0 1-14 15h-22L184 62z" fill="#b98644" /><circle cx="112" cy="180" r="44" fill="#087f5b" /><text x="112" y="195" textAnchor="middle" fontWeight="800" fontSize="40" fill="#ffffff">DS</text></svg>
);

export function OrderScreen({ id, go }: { id: string; go: (r: Route, o?: { replace?: boolean }) => void }) {
  const { config, toast } = useApp();
  const [order, setOrder] = useState<OrderView | null>(null);
  const t = textOf(order?.restaurantKind);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<'pay' | 'cancel' | 'back' | 'received' | 'notReceived' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [way, setWay] = useState<CancelWay | null>(null); // the customer keeps the order another way: what is being done now
  const [cancelled, setCancelled] = useState<'ANSWERED' | 'SILENT' | null>(null); // cancelled just now, on this screen
  const [info, setInfo] = useState(false);
  const [editing, setEditing] = useState(false); // a dish ran out: the page where the order is changed
  const [saidPaid, setSaidPaid] = useState(false); // "I have sent it": only what this screen shows, the server hears about money from the bank
  const { reorder, busy: reordering } = useReorder(go);
  const [receipt, setReceipt] = useState<{ mime: string; dataBase64: string } | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const alive = useRef(true);
  const prevStage = useRef<CustomerStage | null>(null);
  const [paidNotice, setPaidNotice] = useState(false);

  const adopt = useCallback((o: OrderView) => { setOrder(o); setAnchor(anchorOf(o.serverNow, performance.now())); setError(null); }, []);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try { adopt((await api.order(id, signal)).order); }
    catch (e) { if ((e as { name?: string }).name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError(0, 'NETWORK')); }
  }, [id, adopt]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { const ac = new AbortController(); void refresh(ac.signal); return () => ac.abort(); }, [refresh]);

  // Polling (not push): cadence depends on the stage, stops when terminal, pauses while the page is hidden.
  const stage = order?.stage;
  // APK: once the order is being cooked, ask (one time) to tell the customer when it is ready. Not on the payment step: the dialog would be in the way there.
  const cooking = stage === 'PREPARING';
  const extraPay = order?.shortage?.state === 'PAYING';
  // Each new payment asks for money afresh: "I have sent it" was said about the earlier one.
  useEffect(() => { setSaidPaid(false); }, [extraPay]);
  useEffect(() => { if (isAndroidApp && cooking) void enableOrderPush(true); }, [cooking]);
  useEffect(() => {
    if (!stage) return;
    const every = extraPay ? 4000 : pollIntervalMs(stage);
    if (every === null) return;
    let timer: number | undefined;
    const start = () => { stop(); timer = window.setInterval(() => void refresh(), every); };
    const stop = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; };
    const vis = () => { if (document.hidden) stop(); else { void refresh(); start(); } };
    document.addEventListener('visibilitychange', vis);
    if (!document.hidden) start();
    return () => { document.removeEventListener('visibilitychange', vis); stop(); };
  }, [stage, extraPay, refresh]);

  // The moment payment turns into cooking, tell the customer in plain sight (once per order; remembered so a reload does not repeat it).
  useEffect(() => {
    if (!order) return;
    const key = `ds.paidSeen.${order.id}`;
    let seen = false;
    try { seen = localStorage.getItem(key) === '1'; } catch { /* storage may be unavailable */ }
    if (shouldAnnouncePaid(prevStage.current, order.stage, seen, order.paidAt, order.serverNow)) {
      try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
      setPaidNotice(true);
      haptic.success();
    }
    prevStage.current = order.stage;
  }, [order]);

  const payCounting = extraPay ? Boolean(order?.shortage?.payment?.instructions?.expiresAt) : order?.stage === 'PAYMENT_PENDING' && Boolean(order.payment?.instructions?.expiresAt);
  const perfNow = useNow(1000, payCounting);

  if (!order && !error) return <OrderDetailSkeleton />;
  if (!order) return <div className="flow"><FlowHead back={() => go({ name: 'orders' })} /><div className="page"><ErrorBox error={error} onRetry={() => void refresh()} /></div></div>;

  const o = order;
  const gone = o.shortage ?? null;
  // The difference of a changed order is paid like an order: the same screens, a smaller sum.
  const top = gone?.state === 'PAYING' ? gone.payment : null;
  const pay: OrderView['payment'] = top ? { ...top, mode: top.instructions?.isTest ?? o.isTest ? 'MOCK' : 'REAL', method: 'CARD' } : o.payment;
  const ins = pay?.instructions ?? null;
  const cash = o.payment?.method === 'CASH';
  const name = o.restaurantName;
  // "O‘zim olib ketaman": no courier, the customer collects the order at the restaurant (and pays cash at its counter).
  const pickup = o.deliveryMode === 'PICKUP';
  const payLeft = (o.stage === 'PAYMENT_PENDING' || top) && anchor ? paymentRemainingSeconds(ins?.expiresAt, anchor, perfNow) : null;
  const face = orderFace({ ...o, payment: pay }, payLeft);
  const trouble = gone && gone.state !== 'KEPT' ? null : troubleHint(o, payLeft);
  const dueSom = cash ? pay?.cash?.dueSom ?? pay?.amountSom ?? o.foodTotalSom : 0;
  const asked = gone?.state === 'ASKED';
  const back = () => go({ name: 'orders' });
  const home = () => go({ name: 'home' });
  const writeAbout = () => go({ name: 'supportNew', orderId: o.id });
  const repeat = canReorder(o) ? () => void reorder(o) : null;
  const askCancel = o.cancel.allowed ? () => { setInfo(false); setConfirmCancel(true); } : null;

  const act = async (what: NonNullable<typeof busy>, run: () => Promise<{ order: OrderView }>, onError: (e: unknown) => string, done?: string) => {
    if (busy) return;
    setBusy(what);
    try { adopt((await run()).order); haptic.success(); if (done) toast(done); }
    catch (e) { haptic.error(); toast(onError(e)); if (what === 'pay') void refresh(); }
    finally { setBusy(null); }
  };
  const notSaved = () => t('Saqlab bo‘lmadi. Qayta urinib ko‘ring');
  const mockPay = () => void act('pay', () => api.mockPay(o.id), e => (e instanceof ApiError && e.status === 429 ? t('Biroz kuting va qayta urinib ko‘ring') : t('To‘lovni qayd etib bo‘lmadi')));
  const payCash = () => void act('pay', () => api.payCash(o.id), e => describeCheckoutError(e, o.restaurantKind).message, t('Naqd to‘lov: restoran tasdiqlashini kuting'));
  const received = () => void act('received', () => api.confirmReceived(o.id), notSaved);
  const notReceived = () => void act('notReceived', () => api.reportNotReceived(o.id), notSaved);
  const cancel = () => { setConfirmCancel(false); void act('cancel', () => (asked ? api.shortageCancel(o.id) : api.cancelOrder(o.id, { reasonCode: 'CHANGED_MIND' })), () => t('Bekor qilib bo‘lmadi')); };
  // "Nega bekor qilyapsiz?": an unpaid order is cancelled with the answer, or goes on in cash / as a pickup / from the basket.
  const cancelWith = (answer: CancelAnswer) => {
    setConfirmCancel(false);
    void act('cancel', async () => { const r = await api.cancelOrder(o.id, answer); setCancelled(answer ? 'ANSWERED' : 'SILENT'); return r; }, () => { void refresh(); return t('Bekor qilib bo‘lmadi'); });
  };
  const goOn = async (w: CancelWay) => {
    if (busy || way) return;
    setWay(w);
    try {
      if (w === 'BASKET') {
        const closed = (await api.cancelOrder(o.id, { reasonCode: 'CHANGE_DISHES' })).order;
        setConfirmCancel(false);
        adopt(closed); setCancelled('ANSWERED'); // what is left here when the basket cannot be filled (closed, or the customer keeps another basket)
        if (closed.status !== 'CANCELLED') return; // the money arrived a moment earlier: a refund is being asked for, nothing to order again yet
        await reorder(closed);
      } else {
        const next = (await api.replaceOrder(o.id, w)).order;
        haptic.success();
        toast(w === 'CASH' ? t('Naqd to‘lov: restoran tasdiqlashini kuting') : t('O‘zingiz olib ketasiz, yo‘l haqi yo‘q'));
        go({ name: 'order', id: next.id }, { replace: true });
      }
    } catch (e) {
      haptic.error();
      const code = e instanceof ApiError ? e.code : '';
      toast(w === 'BASKET' ? t('Bekor qilib bo‘lmadi') : code === 'NARX_OZGARGAN' || code === 'MAHSULOT_MAVJUD_EMAS' ? t('Narx yoki menyu o‘zgargan, almashtirib bo‘lmadi. Buyurtmangiz joyida turibdi.') : describeCheckoutError(e, o.restaurantKind).message);
      void refresh();
    } finally { if (alive.current) setWay(null); }
  };
  const copy = async (text: string) => {
    haptic.tap();
    try { await navigator.clipboard.writeText(text.replace(/\D/g, '')); toast(t('Nusxalandi')); } catch { toast(t('Nusxalab bo‘lmadi')); }
  };
  const showReceipt = () => {
    setReceiptBusy(true);
    api.refundReceipt(id).then(r => setReceipt(r), () => toast(t('Chek rasmini yuklab bo‘lmadi. Keyinroq urinib ko‘ring.'))).finally(() => { if (alive.current) setReceiptBusy(false); });
  };

  const infoButton = <button type="button" onClick={() => { haptic.tap(); setInfo(true); }} aria-label={t('Buyurtma tarkibi')}><Icon as={ReceiptText} size={21} /></button>;
  const stale = error ? <p className="ostale" role="status">{t('Yangilab bo‘lmadi. Oxirgi ma’lumot ko‘rsatilmoqda.')}</p> : null;
  const callQuick = o.restaurantPhone ? { icon: Phone, label: t('Restoran'), href: tel(o.restaurantPhone) } : null;
  const helpQuick = { icon: MessageCircle, label: t('Yordam'), onClick: writeAbout };
  const callLink = o.restaurantPhone ? <FlowLink icon={Phone} label={t('{name}ga qo‘ng‘iroq', { name })} href={tel(o.restaurantPhone)!} /> : null;
  const otherWay = top ? <FlowLink label={t('To‘lamayman, boshqacha o‘zgartiraman')} busy={busy === 'back'} onClick={() => void act('back', () => api.shortageBack(o.id), notSaved)} /> : null;
  const cancelLink = askCancel ? <FlowLink bad label={o.cancel.kind === 'REFUND_REQUEST' ? t('Bekor qilishni so‘rash') : t('Buyurtmani bekor qilish')} busy={busy === 'cancel'} onClick={askCancel} /> : null;
  const repeatLink = repeat ? <FlowLink label={t('Shu buyurtmani takrorlash')} busy={reordering !== null} onClick={repeat} /> : null;

  const sheets = (<>
    {info && <OrderInfoSheet o={o} onClose={() => setInfo(false)} onWrite={writeAbout} onCancel={askCancel} />}
    {confirmCancel && asked && (
      <FlowSheet title={t('Buyurtma bekor qilinsinmi?')} onClose={() => setConfirmCancel(false)}>
        <p className="fsheet-p">{cash ? t('Taom hali tayyorlanmadi, hech narsa to‘lamaysiz.') : t('{sum} to‘lagan kartangizga qaytariladi. Pulni DS qaytaradi.', { sum: som(o.payment?.amountSom ?? o.foodTotalSom) })}</p>
        <div className="fsheet-acts">
          <FlowButton label={t('Ortga')} onClick={() => setConfirmCancel(false)} />
          <FlowLink bad label={t('Ha, bekor qilish')} onClick={cancel} />
        </div>
      </FlowSheet>
    )}
    {confirmCancel && !asked && o.cancel.kind === 'UNPAID' && (
      <CancelSheet o={o} busy={way ?? (busy === 'cancel' ? 'cancel' : null)} canBasket={repeat !== null} onClose={() => { if (!way) setConfirmCancel(false); }} onCancel={cancelWith} onWay={w => void goOn(w)} />
    )}
    {confirmCancel && !asked && o.cancel.kind === 'REFUND_REQUEST' && (
      <FlowSheet title={t('Bekor qilishni so‘raymizmi?')} onClose={() => setConfirmCancel(false)}>
        <p className="fsheet-p">{t('Pul to‘langan, shuning uchun so‘rov {name}ga boradi. Pulni qaytarishni restoran hal qiladi.', { name })}</p>
        <div className="fsheet-acts">
          <FlowButton label={t('Yo‘q, kutaman')} onClick={() => setConfirmCancel(false)} />
          <FlowLink bad label={t('Ha, so‘rov yuborish')} onClick={cancel} />
        </div>
      </FlowSheet>
    )}
    {receipt && (
      <FlowSheet title={t('Qaytarish cheki')} onClose={() => setReceipt(null)}>
        <img alt={t('Restoran yuborgan bank cheki')} src={`data:${receipt.mime};base64,${receipt.dataBase64}`} style={{ maxWidth: '100%', borderRadius: 20 }} />
        <FlowButton label={t('Chekni yopish')} onClick={() => setReceipt(null)} />
      </FlowSheet>
    )}
  </>);

  if (editing && asked) return <ShortageEdit o={o} onClose={() => setEditing(false)} onStale={() => { setEditing(false); void refresh(); }} onDone={next => { setEditing(false); adopt(next); haptic.success(); if (next.shortage?.state === 'KEPT') toast(t('Buyurtma yangilandi')); }} />;

  // ------------------------------------------------------------------ the money arrived (once per order; stays until it is read)
  if (paidNotice && (face === 'RESTAURANT_WAIT' || face === 'COOKING')) {
    return (<>
      <GreenScreen id="paid">
        <FlowHead green back={back} right={infoButton} />
        <h1 className="gh">{cash ? t('{name} qabul qildi', { name }) : t('Pulingiz keldi')}</h1>
        <p className="gp">{face === 'RESTAURANT_WAIT' ? t('{name} buyurtmani qabul qilsa, taom tayyorlana boshlaydi', { name })
          : cash ? (pickup ? t('Taom tayyorlanyapti. {sum}ni kassada berasiz.', { sum: som(dueSom) }) : t('Taom tayyorlanyapti. {sum}ni taomni olganda naqd berasiz.', { sum: som(dueSom) })) : t('Taom tayyorlanyapti')}</p>
        <div className="gcheck" aria-hidden><Check size={110} strokeWidth={2.6} /></div>
        <div className="ofoot">
          <FlowButton tone="white" label={t('Tushunarli')} onClick={() => setPaidNotice(false)} />
          {askCancel && <FlowLink label={t('Buyurtmani bekor qilish')} onClick={askCancel} />}
        </div>
      </GreenScreen>
      {sheets}
    </>);
  }

  // ------------------------------------------------------------------ pay to the card
  if (face === 'PAY' && pay && !saidPaid) {
    const card = pay.mode === 'REAL' ? ins?.cardNumber ?? null : null;
    const hurry = payLeft !== null && payLeft <= LITTLE_TIME_S;
    return (<>
      <GreenScreen id="pay">
        <FlowHead green back={back} right={<>
          {payLeft !== null && <span className={`gtimer mono ${hurry ? 'hurry' : ''}`} role="timer" aria-label={t('To‘lashga qolgan vaqt')}><Icon as={Timer} size={20} />{timerText(payLeft)}</span>}
          {infoButton}
        </>} />
        <div className="gpay">
          <p>{top ? t('Farqini shu kartaga o‘tkazing') : card ? t('Shu kartaga o‘tkazing') : t('To‘lov summasi')}</p>
          <p className="gpay-sum mono">{som(pay.amountSom).replace(/ [^\d ]+$/, '')}</p>
          {card
            ? <button type="button" onClick={() => void copy(String(pay.amountSom))}>{t('so‘m, aniq shu summa')}<Icon as={Copy} size={18} /></button>
            : <p>{t('so‘m')}</p>}
        </div>
        {card && (
          <div className="gcard" role="group" aria-label={t('To‘lov kartasi')}>
            <div><span className="ellipsis">{name}</span><b>{cardBrand(card)}</b></div>
            <button type="button" className="gcard-no mono" onClick={() => void copy(card)} aria-label={t('Karta raqamini nusxalash')}>{groupCard(card)}</button>
            <span className="ellipsis">{ins?.cardHolder ?? name}</span>
          </div>
        )}
        <div className="ofoot">
          {stale}
          {card
            ? <FlowButton tone="white" icon={Copy} label={t('Karta raqamini nusxalash')} onClick={() => void copy(card)} />
            : config?.mockPaymentAvailable && <FlowButton tone="white" label={t('Sinov to‘lovini bajarish')} busy={busy === 'pay'} onClick={mockPay} />}
          {!card ? <p className="gfoot">{t('Sinov rejimi: haqiqiy pul olinmaydi.')}</p>
            : hurry
              ? <button type="button" className="gfoot" onClick={() => { haptic.tap(); setSaidPaid(true); }}>{t('Vaqt tugayapti')}<u>{t('Pulni o‘tkazib bo‘ldim')}</u></button>
              : <p className="gfoot">{ins?.manualCheck ? t('O‘tkazgach shu yerga qayting. {name} pulni ko‘rib, buyurtmani o‘zi tasdiqlaydi.', { name }) : t('O‘tkazgach shu yerga qayting. Pul tushganini o‘zimiz ko‘ramiz.')}</p>}
          {otherWay ?? (askCancel && o.cancel.kind === 'UNPAID' ? <FlowLink label={t('To‘lay olmayapman yoki bekor qilaman')} busy={busy === 'cancel'} onClick={askCancel} /> : null)}
        </div>
      </GreenScreen>
      {sheets}
    </>);
  }

  // ------------------------------------------------------------------ at the door / ready to be collected
  if (face === 'DOOR' || face === 'ASK_RECEIVED' || face === 'PICKUP_READY') {
    const atDoor = face === 'DOOR';
    const pays = doorPay(o, dueSom);
    return (<>
      <GreenScreen id="door">
        <FlowHead green back={back} right={infoButton} />
        <h1 className="gh">{face === 'PICKUP_READY' ? t('Taomingiz tayyor') : atDoor ? t('Kuryer eshik oldida') : t('Taomni oldingizmi?')}</h1>
        <p className="gp">
          {face === 'PICKUP_READY'
            ? <>{t('{name}ga borib, {code} raqamini ayting', { name, code: o.code })}{o.pickupAddress ? <><br />{o.pickupAddress}</> : null}{cash ? <><br />{t('Kassada {sum} berasiz', { sum: som(dueSom) })}</> : null}</>
            : atDoor
              ? pays.length > 0 ? pays.map((x, i) => <span key={x}>{i > 0 && <br />}{x}</span>) : t('Taomni kutib oling')
              : o.deliveredAt ? t('{time} da yetkazildi deb belgilandi', { time: clock(o.deliveredAt) }) : null}
        </p>
        <Bag />
        <div className="ofoot">
          {stale}
          {face === 'PICKUP_READY'
            ? <>
                {o.pickupPoint && <FlowButton tone="white" icon={Navigation} label={t('Yo‘lni ko‘rsatish')} onClick={() => openMapPoint(o.pickupPoint!)} />}
                {callLink}
              </>
            : <>
                <FlowButton tone="white" label={t('Taomni oldim')} busy={busy === 'received'} onClick={received} />
                <FlowLink label={t('Ololmadim')} busy={busy === 'notReceived'} onClick={o.canReportNotReceived ? notReceived : writeAbout} />
              </>}
        </div>
      </GreenScreen>
      {sheets}
    </>);
  }

  if (face === 'DONE') return <><OrderDone key={`${o.id}:${o.rating ? 1 : 0}`} o={o} back={back} info={infoButton} adopt={adopt} repeat={repeat} repeating={reordering !== null} />{sheets}</>;

  // ------------------------------------------------------------------ every other moment: one picture, one sentence, one or two ways on
  const s = still(face);
  const steps = flowSteps(saidPaid && face === 'PAY' ? 'CHECKING' : face, pickup);
  return (
    <div className="flow">
      <FlowHead back={back} sub={`${name}, ${o.code}`} right={infoButton} />
      <div className="ostat">
        {s.art}
        <h1 className={s.big ? 'big' : ''}>{s.title}</h1>
        {s.text && <p>{s.text}</p>}
        {steps && (
          <ol className="osteps" aria-label={t('Buyurtma holati')}>
            {steps.map(x => {
              const walking = x.key === 'ROAD' && face === 'WALKING';
              return (
                <li key={x.key} className={x.state} aria-current={x.state === 'current' ? 'step' : undefined}>
                  <span><Icon as={x.state === 'done' ? Check : walking ? Footprints : pickup && x.key === 'HOME' ? ShoppingBag : x.key === 'COOK' && o.restaurantKind === 'SHOP' ? PackageCheck : STEP[x.key].icon} size={22} /></span>
                  {pickup && x.key === 'HOME' ? t('Olib ketish') : t(STEP[x.key].label)}
                </li>
              );
            })}
          </ol>
        )}
        {s.extra}
        {gone?.state === 'KEPT' && steps && <div className="fnote" role="status"><Icon as={Check} size={22} /><div><b>{t('Buyurtma yangilandi')}</b>{keptText(o, cash)}</div></div>}
        {o.addressChange && steps && <div className="fnote" role="status"><Icon as={Navigation} size={22} /><div><b>{t('Manzil o‘zgardi')}</b>{addressChangeText(o)}</div></div>}
        {o.refund?.status === 'REJECTED' && steps && <div className="fnote" role="status"><Icon as={CircleDollarSign} size={22} /><div>{t('Restoran bekor qilish so‘rovini rad etdi, buyurtma davom etyapti.')}</div></div>}
        {trouble && face === 'CHECKING' && <div className="fnote" role="alert"><Icon as={Clock} size={22} /><div>{trouble}</div></div>}
      </div>
      <div className="ofoot">{stale}{s.foot}</div>
      {sheets}
    </div>
  );

  interface Still { art: ReactNode; title: string; big?: boolean; text?: string | null; extra?: ReactNode; foot: ReactNode }
  function still(f: OrderFace): Still {
    const pic = (part: number | null): ReactNode => <RingArt part={part}><DishPic url={o.items.find(i => i.imageUrl)?.imageUrl ?? o.restaurantImageUrl} name={o.items[0]?.name ?? name} width={640} /></RingArt>;
    const quick = <FlowQuick items={[pickup && o.pickupPoint ? { icon: MapIcon, label: t('Xarita'), onClick: () => openMapPoint(o.pickupPoint!) } : null, callQuick, helpQuick]} />;
    const courier = o.courier?.name ? <Suspense fallback={null}><CourierLiveCard courier={o.courier} kind={o.restaurantKind} /></Suspense> : null;
    const way = (walk: boolean): ReactNode => {
      const icon = <IconArt icon={walk ? Footprints : Bike} />;
      const from = o.mapPoints?.restaurant; const to = o.mapPoints?.customer;
      return from && to && !courier ? <div className="fring map"><Suspense fallback={null}><WayMap from={from} to={to} walk={walk} fallback={icon} /></Suspense></div> : icon;
    };
    switch (f) {
      case 'DISH_GONE': {
        const lost = gone!.missing.map(m => m.name).join(', ');
        const left = o.items.some(i => !i.packaging && i.unitSom > 0 && !gone!.missing.some(m => m.itemId === i.id));
        return { art: <RingArt part={0}><DishPic url={o.items.find(i => i.id === gone!.missing[0]?.itemId)?.imageUrl} name={lost} width={640} /></RingArt>, title: t('{dish} tugab qolibdi', { dish: lost }),
          text: left ? t('Uzr so‘raymiz. Qolgan taomlar bor. Nima qilaylik?') : t('Uzr so‘raymiz. O‘rniga boshqa taom tanlaysizmi?'),
          foot: <>
            <FlowButton icon={Pencil} label={t('Buyurtmani o‘zgartirish')} onClick={() => setEditing(true)} />
            <FlowLink bad label={cash ? t('Buyurtmani bekor qilish') : t('Bekor qilish, {sum} qaytadi', { sum: som(o.payment?.amountSom ?? o.foodTotalSom) })} busy={busy === 'cancel'} onClick={() => setConfirmCancel(true)} />
            <p className="ofoot-note">{Date.parse(gone!.answerBy) > Date.parse(o.serverNow) ? t('{time} gacha javob bo‘lmasa, sizga qo‘ng‘iroq qilamiz.', { time: clock(gone!.answerBy) }) : t('Tez orada sizga qo‘ng‘iroq qilamiz. Shu yerda javob bersangiz ham bo‘ladi.')}</p>
          </> };
      }
      case 'PAY': // the customer said the money is on its way
        return { art: <IconArt icon={CreditCard} />, title: t('Pulingizni kutyapmiz'), text: t('Pul tushishi bilan shu yerda o‘zi ko‘rinadi. Sahifani yopsangiz ham bo‘ladi.'),
          foot: <><FlowButton tone="next" icon={ArrowLeft} label={t('Karta raqamiga qaytish')} onClick={() => setSaidPaid(false)} /><FlowLink label={t('Yordamga yozish')} onClick={writeAbout} /></> };
      case 'PAY_QUEUED':
        return { art: <IconArt icon={CreditCard} />, title: t('Karta raqami hozir chiqadi'), text: t('Boshqa mijoz to‘layapti. Kutib turing, raqam shu yerda o‘zi ko‘rinadi.'),
          foot: <>{pay?.queued && !top && <FlowButton label={t('Naqd to‘layman')} busy={busy === 'pay'} onClick={payCash} />}{otherWay ?? cancelLink}</> };
      case 'PAY_NO_CARD':
        return { art: <IconArt icon={CreditCard} tone="bad" />, title: t('Hozir pul o‘tkazmang'), text: t('{name}ning karta raqami vaqtincha yo‘q. Restoranga qo‘ng‘iroq qiling yoki keyinroq qaytib keling.', { name }),
          foot: <>{o.restaurantPhone ? <FlowQuick items={[callQuick, helpQuick]} /> : <FlowButton label={t('Yordamga yozish')} onClick={writeAbout} />}{otherWay ?? cancelLink}</> };
      case 'PAY_OVER': case 'EXPIRED':
        return cash
          ? { art: <IconArt icon={TimerOff} tone="soft" />, title: t('{name} javob bermadi', { name }), text: t('Restoran buyurtmani vaqtida tasdiqlamadi. Taom tayyorlanmaydi, hech narsa to‘lamaysiz.'),
            foot: <><FlowButton label={t('Restoranlarni ko‘rish')} onClick={home} />{repeatLink}</> }
          : { art: <IconArt icon={TimerOff} tone="soft" />, title: t('To‘lov vaqti tugadi'), text: t('Endi pul o‘tkazmang. O‘tkazib bo‘lgan bo‘lsangiz, yozing: topib beramiz.'),
            foot: <><FlowButton label={t('Pul o‘tkazgandim')} onClick={writeAbout} />{otherWay}{repeat && f === 'EXPIRED' && <FlowLink label={t('Qayta buyurtma berish')} busy={reordering !== null} onClick={repeat} />}</> };
      case 'CASH_WAIT':
        return { art: pic(null), title: t('{name} javobini kutyapmiz', { name }),
          text: [pay?.cash?.acceptBy ? t('{time} gacha tasdiqlaydi.', { time: clock(pay.cash.acceptBy) }) : '', pickup ? t('{sum}ni kassada naqd berasiz.', { sum: som(dueSom) }) : t('{sum}ni taomni olganda naqd berasiz.', { sum: som(dueSom) })].filter(Boolean).join(' '),
          foot: cancelLink ?? quick };
      case 'CHECKING':
        return { art: <IconArt icon={CreditCard} />, title: t('Pulingiz tekshirilyapti'), text: t('Tasdiqlangach taom tayyorlana boshlaydi. Holat o‘zi yangilanadi.'),
          foot: trouble ? <><FlowButton label={t('Yordamga yozish')} onClick={writeAbout} />{callLink}</> : <>{quick}{cancelLink}</> };
      case 'RESTAURANT_WAIT':
        return { art: pic(null), title: t('{name} javobini kutyapmiz', { name }), text: t('Pulingiz keldi. Restoran qabul qilsa, taom tayyorlana boshlaydi.'), foot: <>{quick}{cancelLink}</> };
      case 'COOKING':
        return { art: pic(null), title: t('Taom tayyorlanyapti'),
          text: pickup ? t('Tayyor bo‘lganda xabar beramiz') : o.deliveryPreference === 'WALK_OK' ? t('Restoran piyoda olib borishga rozi bo‘lmasa, kuryer chaqiriladi') : t('Tayyor bo‘lishi bilan kuryerga beriladi'), foot: quick };
      case 'READY': {
        const assigned = o.stage === 'COURIER_ASSIGNED';
        return { art: courier ? <IconArt icon={Bike} /> : pic(1), title: t('Taom tayyor'),
          text: assigned || o.stage === 'TAXI_ACCEPTED' ? t('Kuryer {name}ga kelyapti', { name }) : o.stage === 'TAXI_REQUESTED' ? t('Kuryer chaqirildi') : t('Kuryer chaqirilyapti'), extra: courier, foot: quick };
      }
      case 'ROAD':
        return { art: way(false), title: t('Kuryer yo‘lda'), text: o.delivery.note === 'DS_COURIER' || o.delivery.onCardSom !== undefined ? t('{name}dan chiqdi', { name }) : t('{name}dan chiqdi. Yo‘l haqini o‘ziga berasiz.', { name }), extra: courier, foot: quick };
      case 'WALKING':
        return { art: way(true), title: t('{name} olib kelyapti', { name }), text: t('Piyoda yo‘lda, yo‘l haqi yo‘q'), foot: quick };
      case 'SEARCHING':
        return { art: <IconArt icon={Search} />, title: t('Kuryer qidiryapmiz'), text: t('Odatdagidan ko‘proq vaqt ketyapti. Jamoamiz shug‘ullanyapti, buyurtmangiz bekor bo‘lmaydi.'),
          foot: <><FlowButton label={t('Yordamga yozish')} onClick={writeAbout} />{callLink}</> };
      case 'NOT_RECEIVED':
        return { art: <IconArt icon={PhoneCall} />, title: t('Hozir qo‘ng‘iroq qilamiz'), text: t('Operator xabaringizni oldi. Telefoningiz yoningizda bo‘lsin.'),
          foot: <><FlowButton label={t('Taomni oldim')} busy={busy === 'received'} onClick={received} /><FlowLink label={t('Yordamga yozish')} onClick={writeAbout} /></> };
      case 'REFUND_ASKED':
        return { art: <IconArt icon={Clock} />, title: t('So‘rov yuborildi'), text: t('{name} javobini kutyapmiz. Pul qaytsa, shu yerda ko‘rasiz.', { name }), foot: quick };
      case 'REFUND_SENT':
        return { art: <IconArt icon={HeartHandshake} />, title: t('Pulingiz qaytdi'), text: t('{name} pulni kartangizga o‘tkazdi', { name }),
          foot: <>
            {o.refund?.hasReceipt ? <FlowButton label={t('Chekni ko‘rish')} busy={receiptBusy} onClick={showReceipt} /> : <FlowButton label={t('Restoranlarni ko‘rish')} onClick={home} />}
            <FlowLink label={t('Pul kelmadimi? Yozing')} onClick={writeAbout} />
          </> };
      default: {
        const why = closeReasonText(o);
        const owed = o.refund ? o.refund.status !== 'REJECTED' : false;
        const paid = !cash && Boolean(o.paidAt);
        if (cancelled && !why && !owed && !paid) {
          return { art: <IconArt icon={Check} />, title: t('Buyurtma bekor qilindi'), text: cancelled === 'ANSWERED' ? t('Hech narsa to‘lamaysiz. Javobingiz uchun rahmat.') : t('Hech narsa to‘lamaysiz.'),
            foot: <><FlowButton label={t('Restoranlarni ko‘rish')} onClick={home} />{repeatLink}</> };
        }
        return { art: <IconArt icon={Ban} tone={why ? 'bad' : 'soft'} />, title: why ? t('{name} qabul qila olmadi', { name }) : t('Bekor qilindi'),
          text: [why, owed ? t('{sum} kartangizga qaytariladi, chekini shu yerda ko‘rasiz.', { sum: som(pay?.amountSom ?? o.foodTotalSom) }) : paid ? t('Pul haqida savolingiz bo‘lsa, yozing.') : t('Taom tayyorlanmaydi, hech narsa to‘lamaysiz.')].filter(Boolean).join(' '),
          foot: <><FlowButton label={why ? t('Boshqa restoran tanlash') : t('Restoranlarni ko‘rish')} onClick={home} />{owed || paid ? <FlowLink label={t('Yordamga yozish')} onClick={writeAbout} /> : repeatLink}</> };
      }
    }
  }
}

/** After a change: the new sum, and what happens to the difference. */
const keptText = (o: OrderView, cash: boolean): string => {
  const s = o.shortage!;
  const total = t('Yangi summa: {sum}.', { sum: som(s.newTotalSom ?? o.foodTotalSom) });
  if (cash || s.refundSom <= 0) return total;
  return `${total} ${s.refundStatus === 'SENT' || s.refundStatus === 'CONFIRMED' ? t('{sum} kartangizga qaytarildi.', { sum: som(s.refundSom) }) : t('{sum} kartangizga qaytariladi.', { sum: som(s.refundSom) })}`;
};

/** The payment system by the first digits (what is printed on the plastic); unknown = nothing. */
const cardBrand = (n: string): string => (/^9860/.test(n) ? 'HUMO' : /^(8600|5614)/.test(n) ? 'UZCARD' : '');

export { confirmDialog };
