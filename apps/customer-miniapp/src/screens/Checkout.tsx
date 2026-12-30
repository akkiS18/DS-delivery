import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Banknote, Bike, Check, ChevronRight, CircleAlert, CreditCard, Footprints, House, MapPin, Phone, Plus, ShoppingBag, TrendingUp, type LucideIcon } from 'lucide-react';
import { DishPic, FlowBar, FlowButton, FlowHead, FlowLink, FlowSheet } from '../components/Flow';
import { LocationPicker } from '../components/LocationPicker';
import type { MapState } from '../lib/mapConfig';
import { CheckoutSkeleton } from '../components/Skeletons';
import { Icon } from '../components/ui';
import { api, ApiError, type CheckoutBody } from '../lib/api';
import { cartView } from '../lib/cart';
import { describeCheckoutError, type Described } from '../lib/checkoutErrors';
import { checkoutStep, isWaiting } from '../lib/checkoutStep';
import { courierCheckoutState } from '../lib/courierCheckout';
import { fareChange, fareLine, kmText, knownFare, moneySplit, surgeTexts } from '../lib/deliveryFare';
import { newKey, som } from '../lib/format';
import { openMapPoint } from '../lib/mapLink';
import { chosenMethod, methodChoices } from '../lib/payMethod';
import { deliveryChosen, keepTaxi } from '../lib/taxi';
import type { CourierQuote, DeliveryFare, MapPoint, Nearby, PaymentMethod, PaymentOptions, TaxiOption } from '../lib/types';
import type { Route } from '../lib/router';
import { haptic } from '../lib/telegram';
import { formatPhone, groupPhone, hasErrors, localDigits, normalizePhone, validateAddress } from '../lib/validation';
import { useApp } from '../state';
import { t, textOf } from '../i18n';

const KEY_STORAGE = 'ds.checkoutKey.v1';
/** One idempotency key per cart content: a double tap, a retry after a lost response or a reload re-uses it and can never create a second order. */
const keyFor = (signature: string): string => {
  try {
    const raw = window.sessionStorage.getItem(KEY_STORAGE);
    const saved = raw ? JSON.parse(raw) as { signature: string; key: string } : null;
    if (saved && saved.signature === signature) return saved.key;
    const key = newKey();
    window.sessionStorage.setItem(KEY_STORAGE, JSON.stringify({ signature, key }));
    return key;
  } catch { return newKey(); }
};
const forgetKey = () => { try { window.sessionStorage.removeItem(KEY_STORAGE); } catch { /* ignore */ } };

export function Checkout({ go }: { go: (r: Route, o?: { replace?: boolean }) => void }) {
  const { cart, dispatch, profile, refreshProfile } = useApp();
  const t = textOf(cart.restaurantKind);
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [text, setText] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [mapState, setMapState] = useState<MapState>('loading');
  const [mapOpen, setMapOpen] = useState(false);
  const [save, setSave] = useState(true);
  const [phoneInput, setPhoneInput] = useState('');
  const phoneEdited = useRef(false);
  const [walk, setWalk] = useState(false);
  // Walking is offered only by a restaurant that allows it (the server says so in the quote); everywhere else the option is not shown.
  const [walkingAvailable, setWalkingAvailable] = useState(false);
  // "O‘zim olib ketaman": offered only where the server says so (restaurant switch + platform rollout switch). No address, no taxi.
  const [pickup, setPickup] = useState(false);
  const [pickupAvailable, setPickupAvailable] = useState(false);
  const [pickupAddress, setPickupAddress] = useState<string | null>(null);
  const [pickupPoint, setPickupPoint] = useState<MapPoint | null>(null);
  /** The customer tapped the button before answering this question: it is marked red until answered. */
  const [missed, setMissed] = useState<'way' | 'pay' | null>(null);
  const [sheet, setSheet] = useState<'address' | 'phone' | 'fare' | null>(null); // address and phone are edited in a sheet opened from their row
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<Described | null>(null);
  const busy = useRef(false);
  // The taxi services that can be booked now (null = still loading). With several of them the customer chooses; the delivery price is theirs.
  const [taxiOptions, setTaxiOptions] = useState<TaxiOption[] | null>(null);
  const [taxiId, setTaxiId] = useState<string | null>(null);
  const [courierPicked, setCourierPicked] = useState(false); // the DS Kuryer tile; like every other choice it starts untouched
  const [quoted, setQuoted] = useState(false); // the first quote is in: until then it is not known whether a courier is offered at all
  const [nearby, setNearby] = useState<Nearby | null>(null); // the customer is a short walk away: no courier, only walking and pickup
  const [taxiFailed, setTaxiFailed] = useState(false);
  // What the server says the customer may choose for the food payment (null = unknown: card only). `chosen` is the customer's own tap, if any.
  const [payOptions, setPayOptions] = useState<PaymentOptions | null>(null);
  const [chosen, setChosen] = useState<PaymentMethod | null>(null);
  const [courierQuote, setCourierQuote] = useState<CourierQuote | null>(null);
  const [fare, setFare] = useState<DeliveryFare | null>(null); // the price of the way, handed to the courier at the door
  const [changed, setChanged] = useState<{ from: number; to: number } | null>(null); // it moved while the customer was ordering
  const [quoteTick, setQuoteTick] = useState(0);

  const loadTaxis = useCallback(() => {
    setTaxiFailed(false);
    api.taxiCompanies().then(r => { setTaxiOptions(r.companies); setTaxiId(cur => keepTaxi(r.companies, cur)); }, () => setTaxiFailed(true));
  }, []);
  useEffect(() => { loadTaxis(); }, [loadTaxis]);

  // The saved phone is put into the input (the customer can still change it); an empty profile leaves the input empty.
  useEffect(() => {
    if (profile?.phone && !phoneEdited.current) setPhoneInput(formatPhone(profile.phone));
  }, [profile?.phone]);

  const addresses = profile?.addresses ?? [];
  useEffect(() => {
    if (selected !== null || !profile) return;
    setSelected(profile.defaultAddressId ?? profile.lastUsedAddressId ?? addresses[0]?.id ?? 'new');
  }, [profile, selected, addresses]);

  const savedAddress = addresses.find(a => a.id === selected) ?? null;
  const activeCoords = selected === 'new'
    ? coords
    : (savedAddress?.lat != null && savedAddress?.lng != null ? { lat: savedAddress.lat, lng: savedAddress.lng } : null);

  const itemsKey = useMemo(() => cart.lines.map(l => `${l.productId}:${l.quantity}`).join(','), [cart.lines]);
  useEffect(() => {
    if (!cart.restaurantId || cart.lines.length === 0) return;
    const ac = new AbortController();
    api.quote(cart.restaurantId, cart.lines.map(l => ({ productId: l.productId, quantity: l.quantity })), activeCoords, ac.signal)
      .then(q => {
        setQuoted(true);
        setPayOptions(q.ok ? q.paymentOptions ?? null : null);
        setCourierQuote(q.ok ? q.courier ?? null : null);
        setNearby(q.ok ? q.nearby ?? null : null);
        setFare(q.ok ? q.fare ?? null : null);
        const can = q.ok && q.walkingAvailable === true;
        setWalkingAvailable(can);
        if (!can) setWalk(false);
        const canPick = q.ok && q.pickupAvailable === true;
        setPickupAvailable(canPick);
        setPickupAddress(q.ok ? q.pickupAddress ?? null : null);
        setPickupPoint(q.ok ? q.pickupPoint ?? null : null);
        if (!canPick) setPickup(false);
      }, () => { if (ac.signal.aborted) return; setQuoted(true); setCourierQuote(null); setNearby(null); setFare(null); /* no advice: card only, no walking, no pickup */ });
    return () => ac.abort();
  }, [cart.restaurantId, itemsKey, activeCoords?.lat, activeCoords?.lng, quoteTick]);
  const method = chosenMethod(chosen, payOptions); // null until the customer taps one
  const choices = methodChoices(payOptions);
  const view = cartView(cart);
  const total = view.totalSom;
  const walkOffered = walkingAvailable && ((taxiOptions !== null && taxiOptions.length > 0) || Boolean(courierQuote?.modeEnabled));
  // Next door there is no courier at all (owner 2026-12-12), unless the restaurant offers neither walking nor pickup: the order must stay possible.
  const carriers = !(nearby && (walkOffered || pickupAvailable));
  const known = knownFare(fare);
  const surge = surgeTexts(known);
  const carrierChosen = carriers && !pickup && !walk && (courierPicked || taxiId !== null);
  const courierState = courierCheckoutState({
    courierQuote,
    pickup,
    walk,
    courierPicked: courierPicked && carriers,
    foodTotalSom: total,
    hasTaxiOptions: (taxiOptions?.length ?? 0) > 0,
    fareSom: known?.som ?? null,
    carrier: carrierChosen,
  });

  // Without the price of the way: if the answer to an order was lost and the price moved since, the retry must find that order, not make a second one.
  const signature = useMemo(() => `${cart.restaurantId}|${itemsKey}|${pickup ? 'pickup' : courierState.useCourier ? 'courier' : taxiId ?? ''}|${method ?? ''}|${walk ? 'walk' : ''}`, [cart.restaurantId, itemsKey, taxiId, method, walk, pickup, courierState.useCourier]);

  if (!profile && cart.lines.length > 0) return <CheckoutSkeleton />;
  if (cart.lines.length === 0 || !profile) {
    return (
      <div className="flow">
        <FlowHead back={() => go({ name: 'cart' })} />
        <div className="fempty"><h2>{t('Savat bo‘sh')}</h2><p>{t('Restoran menyusidan taom tanlang')}</p></div>
        <div style={{ padding: '0 20px calc(20px + var(--safe-bottom))' }}><FlowButton label={t('Restoranlarni ko‘rish')} onClick={() => go({ name: 'home' })} /></div>
      </div>
    );
  }

  const restaurant = cart.restaurantName ?? '';
  const phone = normalizePhone(phoneInput);
  // Nothing is pre-selected: until an answer is tapped the button leads to the question instead of placing the order.
  const chosenDelivery = deliveryChosen({ pickup, walk, carriers, courierOffered: courierState.courierPrice !== null, courierPicked, taxiId });
  // A new address needs a spot on the map (courier zone pricing and navigation use it). Only when the map itself cannot be shown does text stand alone.
  const newBad = hasErrors(validateAddress({ addressText: text, lat: coords?.lat ?? null, lng: coords?.lng ?? null }));
  const addressOk = selected === 'new' ? !newBad && (coords !== null || mapState === 'failed') : Boolean(savedAddress && savedAddress.addressText.trim().length >= 3);
  const step = checkoutStep({ busy: submitting, way: chosenDelivery, pickup, address: addressOk, pay: method !== null, phone: phone !== null });
  const noWay = quoted && !walkOffered && !pickupAvailable && courierState.courierPrice === null && !courierState.courierNeedsPoint && (courierState.hideTaxi || (taxiOptions !== null && taxiOptions.length === 0));

  const openMap = () => setMapOpen(true); // the new address becomes the chosen one only when it is saved
  const openAddress = () => { haptic.tap(); if (addresses.length === 0) openMap(); else setSheet('address'); };
  const pick = (what: 'pickup' | 'walk' | 'courier' | { taxi: string }) => {
    haptic.tap();
    setPickup(what === 'pickup'); setWalk(what === 'walk'); setCourierPicked(what === 'courier');
    setTaxiId(typeof what === 'object' ? what.taxi : null);
    setMissed(m => (m === 'way' ? null : m)); setProblem(null);
  };
  const pickPay = (m: PaymentMethod) => { haptic.tap(); setChosen(m); setMissed(x => (x === 'pay' ? null : x)); setProblem(null); };

  const press = () => {
    if (busy.current) return;   // a ref, not just state: two taps in the same frame still send one request
    if (step === 'go') { void place(); return; }
    // Not silently disabled: mark what is missing, or open it.
    if (isWaiting(step)) {
      haptic.error();
      setMissed(step === 'way' ? 'way' : 'pay');
      window.setTimeout(() => document.getElementById(step === 'way' ? 'co-way' : 'co-pay')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }), 50);
    } else if (step === 'addr') openAddress();
    else if (step === 'phone') setSheet('phone');
  };

  /** `agreedFee` = the new price of the way the customer has just accepted. */
  const place = async (agreedFee?: number) => {
    if (busy.current || method === null || !chosenDelivery) return; // never without the customer's own two answers
    busy.current = true; setSubmitting(true); setProblem(null); setChanged(null);
    const fee = agreedFee ?? known?.som;
    const body: CheckoutBody = {
      checkoutKey: keyFor(signature),
      restaurantId: cart.restaurantId!,
      items: cart.lines.map(l => ({ productId: l.productId, quantity: l.quantity })),
      expectedTotalSom: total,
      expectedUnitPrices: Object.fromEntries(view.lines.map(l => [l.productId, l.unitSom])),
      ...(pickup ? {} : selected === 'new'
        ? { address: { addressText: text.trim(), ...(coords ?? {}), save } }
        : { addressId: selected! }),
      ...(phone && phone !== profile.phone ? { phone } : {}),
      ...(!pickup && !walk && !courierState.useCourier && taxiId ? { taxiCompanyId: taxiId } : {}),
      ...(method === 'CASH' ? { paymentMethod: 'CASH' as const } : {}),
      ...(pickup
        ? { deliveryPreference: 'PICKUP' as const }
        : walk
          ? { deliveryPreference: 'WALK_OK' as const }
          : courierState.useCourier && courierState.courierPrice !== null
            ? { deliveryPreference: 'COURIER' as const, expectedDeliveryFeeSom: fee ?? courierState.courierPrice }
            : fee !== undefined ? { expectedDeliveryFeeSom: fee } : {}),
      ...(method === 'CARD' && carrierChosen && known?.onCard && fee !== undefined ? { deliveryFeeOnCard: true as const } : {}),
    };
    try {
      const { order } = await api.createOrder(body);
      forgetKey(); haptic.success();
      dispatch({ type: 'clear' });
      void refreshProfile();
      go({ name: 'order', id: order.id }, { replace: true });
    } catch (e) {
      haptic.error();
      const d = describeCheckoutError(e, cart.restaurantKind);
      if (d.kind === 'PRICE' && d.pricing) dispatch({ type: 'pricing', pricing: d.pricing });
      if (d.kind === 'PRICE' && d.currentLines) dispatch({ type: 'reprice', lines: d.currentLines.filter(l => !l.free && !l.packaging).map(l => ({ productId: l.productId, unitSom: l.baseUnitSom ?? l.unitSom })) });
      if (d.kind === 'PRICE' || d.kind === 'NO_COURIER') setQuoteTick(n => n + 1);
      const moved = d.kind === 'PRICE' && carrierChosen ? fareChange({ seen: known && fee !== undefined ? { ...known, som: fee } : known, foodSom: total, currentTotalSom: d.currentTotalSom, currentDeliveryFeeSom: d.currentDeliveryFeeSom }) : null;
      if (d.kind === 'UNAVAILABLE' && d.unavailableIds?.length) dispatch({ type: 'drop', productIds: d.unavailableIds });
      if (d.kind === 'NO_TAXI') { setTaxiId(null); loadTaxis(); } // the chosen service went away: show the current list
      if (d.kind === 'NO_PICKUP') { setPickup(false); setPickupAvailable(false); } // switched off meanwhile: choose a delivery
      if (moved) { setChanged(moved); return; } // asked in its own sheet, with both prices
      setProblem(d);
      if (!(e instanceof ApiError) || e.code === 'NARX_OZGARGAN') { /* the key is kept: nothing was created */ }
    } finally { busy.current = false; setSubmitting(false); }
  };

  const services = courierState.hideTaxi ? [] : taxiOptions ?? [];
  const loading = !quoted || (carriers && !courierState.hideTaxi && taxiOptions === null && !taxiFailed);
  const addressRow = (
    <SubRow title={selected === 'new' ? text.trim() || t('Manzilni kiriting') : savedAddress?.label ?? t('Manzilni kiriting')}
      sub={addressOk ? (selected === 'new' ? t('Yangi manzil') : savedAddress!.addressText) : t('Xaritada belgilaysiz')}
      ask={!addressOk} act={addressOk ? t('O‘zgartirish') : null} onClick={openAddress} />
  );
  const surgeNote = surge && (
    <button type="button" className="co-surge" onClick={() => { haptic.tap(); setSheet('fare'); }}>
      <Icon as={TrendingUp} size={18} /><span>{surge.short}</span><Icon as={ChevronRight} size={18} />
    </button>
  );
  const ownPickup = pickupAvailable && <FlowLink icon={ShoppingBag} label={t('O‘zim olib ketaman, bepul')} onClick={() => { setSheet(null); setChanged(null); pick('pickup'); }} />;
  const split = step === 'go' || step === 'busy' ? moneySplit({ carrier: carrierChosen && (known !== null || !courierState.useCourier), cash: method === 'CASH', foodSom: total, fare: known }) : null;
  const pickupTitle = t('{name} restorani', { name: restaurant });

  const price = problem?.kind === 'PRICE';
  const label = price && step === 'go' ? t('Tasdiqlash')
    : problem?.kind === 'NETWORK' && step === 'go' ? t('Qayta yuborish')
      : step === 'busy' ? t('Yuborilyapti')
        : step === 'way' ? (method === null ? t('Yuqoridan tanlang') : t('Olish usulini tanlang'))
          : step === 'addr' ? t('Manzilni kiriting')
            : step === 'pay' ? t('To‘lov turini tanlang')
              : step === 'phone' ? t('Telefon raqamini kiriting') : t('Buyurtma berish');

  return (
    <div className="flow with-bar">
      <FlowHead back={() => go({ name: 'cart' })} right={<div className="co-pics" aria-hidden>{cart.lines.slice(0, 3).map(l => <DishPic key={l.productId} url={l.imageUrl} name={l.name} width={160} />)}</div>} />

      <section className="co-q" id="co-way" aria-label={t('Taomni qanday olasiz?')}>
        <div className="co-q-head"><h2>{t('Taomni qanday olasiz?')}</h2>{missed === 'way' && <span role="alert">{t('Birini tanlang')}</span>}</div>
        <div className={`co-card ${missed === 'way' ? 'need' : ''}`} role="radiogroup" aria-label={t('Taomni qanday olasiz?')}>
          {loading ? <div className="co-load" aria-busy="true" aria-label={t('Yuklanmoqda')} /> : (<>
            {carriers && courierState.courierPrice !== null && (
              <Option icon={Bike} title={t('Kuryer olib keladi')} sub={fare ? fareLine(fare) : t('Qat’iy narx: {sum}', { sum: som(courierState.courierPrice) })} strong={known !== null} note={surgeNote} on={courierState.useCourier} onPick={() => pick('courier')}>{addressRow}</Option>
            )}
            {/* Courier mode without a point: its price needs the address first. */}
            {carriers && courierState.courierNeedsPoint && services.length === 0 && (
              <Option icon={Bike} title={t('Kuryer olib keladi')} sub={t('Narxi manzilingizga qarab chiqadi')} on={false} onPick={() => { haptic.tap(); if (addressOk) openMap(); else openAddress(); }} />
            )}
            {/* A taxi service is always shown as the courier, never by its company name (owner 2026-12-12); several of them are numbered. */}
            {carriers && services.map((opt, i) => {
              const on = !walk && !pickup && taxiId === opt.id;
              return <Option key={opt.id} icon={Bike} title={services.length > 1 ? t('{n}-kuryer olib keladi', { n: i + 1 }) : t('Kuryer olib keladi')} sub={fareLine(fare)} strong={known !== null} note={i === services.length - 1 ? surgeNote : null} on={on} onPick={() => pick({ taxi: opt.id })}>{addressRow}</Option>;
            })}
            {carriers && !taxiFailed && (courierState.courierClosed || (services.length === 0 && courierState.courierPrice === null && !courierState.courierNeedsPoint)) && (
              <Option icon={Bike} title={t('Kuryer olib keladi')} sub={t('Hozir bo‘sh kuryer yo‘q')} on={false} dead />
            )}
            {carriers && taxiFailed && !courierState.hideTaxi && (
              <Option icon={Bike} title={t('Kuryer xizmati yuklanmadi')} sub={t('Qayta urinish uchun bosing')} on={false} onPick={loadTaxis} />
            )}
            {walkOffered && <Option icon={Footprints} title={t('Restoran olib keladi')} sub={t('Piyoda, rozi bo‘lsa bepul')} on={walk} onPick={() => pick('walk')}>{addressRow}</Option>}
            {pickupAvailable && (
              <Option icon={ShoppingBag} title={t('O‘zim olib ketaman')} sub={t('Bepul')} on={pickup} onPick={() => pick('pickup')}>
                <SubRow title={pickupTitle} sub={pickupAddress ?? (pickupPoint ? t('Manzilni xaritada ko‘ring') : '')} act={pickupPoint ? t('Xarita') : null}
                  {...(pickupPoint ? { onClick: () => { haptic.tap(); openMapPoint(pickupPoint); } } : {})} />
              </Option>
            )}
          </>)}
        </div>
      </section>
      {nearby && !carriers && (
        <div className="fnote co-note" role="note"><Icon as={Footprints} size={22} /><div>{t('{name} {m} metr narida, piyoda {n} daqiqa', { name: restaurant, m: nearby.meters, n: nearby.walkMinutes })}</div></div>
      )}
      {noWay && <div className="fnote bad co-note" role="alert"><Icon as={CircleAlert} size={22} /><div>{t('Hozir yetkazib beradigan kuryer yo‘q. Birozdan keyin urinib ko‘ring.')}</div></div>}

      <section className="co-q" id="co-pay" aria-label={t('Qanday to‘laysiz?')}>
        <div className="co-q-head"><h2>{t('Qanday to‘laysiz?')}</h2>{missed === 'pay' && <span role="alert">{t('Birini tanlang')}</span>}</div>
        <div className={`co-card ${missed === 'pay' ? 'need' : ''}`} role="radiogroup" aria-label={t('Qanday to‘laysiz?')}>
          {!quoted ? <div className="co-load" style={{ height: 116 }} aria-busy="true" aria-label={t('Yuklanmoqda')} /> : (
            <div className="co-halves">
              {choices.card && <Half icon={CreditCard} title={t('Karta')} sub={choices.cardBusy ? t('Navbat bo‘lishi mumkin') : t('O‘tkazma qilasiz')} on={method === 'CARD'} onPick={() => pickPay('CARD')} />}
              {choices.cash && <Half icon={Banknote} title={t('Naqd')} sub={pickup ? t('Kassada') : t('Taomni olganda')} on={method === 'CASH'} onPick={() => pickPay('CASH')} />}
            </div>
          )}
        </div>
      </section>

      {sheet === 'address' && (
        <FlowSheet title={t('Qayerga olib boraylik?')} onClose={() => setSheet(null)}>
          <div role="radiogroup" aria-label={t('Qayerga olib boraylik?')}>
            {addresses.map(a => (
              <div key={a.id} className={`co-opt ${selected === a.id ? 'on' : ''}`}>
                <button type="button" role="radio" aria-checked={selected === a.id} className="co-row" onClick={() => { haptic.tap(); setSelected(a.id); }}>
                  <span className="co-ico" aria-hidden><Icon as={/uy|дом/i.test(a.label) ? House : MapPin} size={22} /></span>
                  <span className="co-txt"><b>{a.label}</b><small>{a.addressText}</small></span>
                  <span className="co-mark" aria-hidden>{selected === a.id && <Icon as={Check} size={17} />}</span>
                </button>
              </div>
            ))}
            <div className={`co-opt ${selected === 'new' && text.trim() ? 'on' : ''}`}>
              <button type="button" className="co-row" onClick={() => { haptic.tap(); openMap(); }}>
                <span className="co-ico" aria-hidden><Icon as={Plus} size={22} /></span>
                <span className="co-txt"><b>{t('Yangi manzil')}</b><small>{(selected === 'new' && text.trim()) || t('Xaritada belgilaysiz')}</small></span>
                <Icon as={ChevronRight} size={20} />
              </button>
            </div>
          </div>
          <FlowButton label={t('Tayyor')} onClick={() => setSheet(null)} />
        </FlowSheet>
      )}

      {mapOpen && (
        <LocationPicker
          value={coords}
          addressText={text || (courierState.courierNeedsPoint ? savedAddress?.addressText ?? '' : '')}
          keep={save}
          onKeep={setSave}
          onState={setMapState}
          onCancel={() => setMapOpen(false)}
          onSave={({ addressText, lat, lng }) => {
            setSelected('new');
            setText(addressText);
            setCoords(lat !== null && lng !== null ? { lat, lng } : null);
            setMapOpen(false);
            setSheet(null);
          }}
        />
      )}

      {sheet === 'phone' && (
        <PhoneSheet value={phoneInput} onClose={() => setSheet(null)} onDone={v => { phoneEdited.current = true; setPhoneInput(v); setSheet(null); }} />
      )}

      {sheet === 'fare' && known && surge && (
        <FlowSheet title={t('Kuryer narxi')} onClose={() => setSheet(null)}>
          <div className="co-fare">
            <div className="fsum"><span>{t('Yo‘l, {km}', { km: kmText(known.roadM) })}</span><span className="mono">{som(known.baseSom)}</span></div>
            <div className="fsum up"><span>{surge.name}</span><span className="mono">+{som(known.surchargeSom)}</span></div>
            <div className="fsum total"><span>{t('Jami')}</span><span className="mono">{som(known.som)}</span></div>
          </div>
          <p className="fsheet-p">{surge.why} {t('Buyurtma bergach, narxingiz o‘zgarmaydi.')}</p>
          <div className="fsheet-acts"><FlowButton label={t('Tushunarli')} onClick={() => setSheet(null)} />{ownPickup}</div>
        </FlowSheet>
      )}
      {changed && (
        <FlowSheet title={t('Kuryer narxi hozir o‘zgardi')} onClose={() => setChanged(null)}>
          <p className="co-moved"><s className="mono">{som(changed.from)}</s><b className="mono">{som(changed.to)}</b></p>
          <p className="fsheet-p">{surge && known?.som === changed.to ? `${surge.short}. ` : ''}{t('Buyurtma hali yuborilmadi.')}</p>
          <div className="fsheet-acts"><FlowButton label={t('{sum}ga roziman', { sum: som(changed.to) })} onClick={() => void place(changed.to)} />{ownPickup}</div>
        </FlowSheet>
      )}

      <FlowBar>
        {problem && (
          <div className="co-prob" role="alert"><Icon as={CircleAlert} size={20} /><div>
            {price ? t('{message} Yangi summani tasdiqlang.', { message: problem.message })
              : problem.kind === 'NETWORK' ? t('Internet yo‘q. Qayta bosing, buyurtma ikki marta ketmaydi.') : problem.message}
          </div></div>
        )}
        {split && (
          <dl className="co-bill">
            <div><dt>{t('Taom')}</dt><dd>{split.food}</dd></div>
            <div><dt>{t('Kuryer')}{split.km && <small>{split.km}</small>}</dt><dd>{split.wayPrice ?? t('alohida')}</dd></div>
            {split.total && <div className="total"><dt>{t('Jami')}</dt><dd>{split.total}</dd></div>}
            <p>{split.note}</p>
          </dl>
        )}
        <button type="button" className={`co-phone ${phone ? '' : 'ask'}`} onClick={() => { haptic.tap(); setSheet('phone'); }}>
          <Icon as={Phone} size={19} />
          <span className="mono">{phone ? formatPhone(phone) : t('Telefon raqamini kiriting')}</span>
          {phone ? <span className="co-act">{t('O‘zgartirish')}</span> : <Icon as={ChevronRight} size={20} />}
        </button>
        {problem?.kind === 'UNAVAILABLE'
          ? <FlowButton label={t('Savatga qaytish')} onClick={() => go({ name: 'cart' })} />
          : <FlowButton tone={step === 'go' || step === 'busy' ? 'go' : isWaiting(step) ? 'wait' : 'next'} busy={step === 'busy'} label={label}
              sum={step === 'go' || isWaiting(step) ? som(courierState.grandTotalSom) : undefined} onClick={press} />}
      </FlowBar>
    </div>
  );
}

/** One way to get the food. When chosen, what it needs (the address, or where to come) opens right under it. */
function Option({ icon, title, sub, strong, note, on, dead, onPick, children }: { icon: LucideIcon; title: string; sub: string; strong?: boolean; note?: ReactNode; on: boolean; dead?: boolean; onPick?: () => void; children?: ReactNode }) {
  return (
    <div className={`co-opt ${on ? 'on' : ''}`}>
      <button type="button" role="radio" aria-checked={on} className="co-row" disabled={dead} onClick={onPick}>
        <span className="co-ico" aria-hidden><Icon as={icon} size={22} /></span>
        <span className="co-txt"><b>{title}</b><small className={strong ? 'strong' : ''}>{sub}</small></span>
        {!dead && <span className="co-mark" aria-hidden>{on && <Icon as={Check} size={17} />}</span>}
      </button>
      {note}
      {on && children}
    </div>
  );
}

function SubRow({ title, sub, act, ask, onClick }: { title: string; sub: string; act: string | null; ask?: boolean; onClick?: () => void }) {
  const inner = (<>
    <span className={`co-txt ${ask ? 'ask' : ''}`}><b>{title}</b>{sub && <small>{sub}</small>}</span>
    {act ? <span className="co-act">{act}</span> : ask ? <Icon as={ChevronRight} size={20} /> : null}
  </>);
  return onClick ? <button type="button" className="co-sub" onClick={onClick}>{inner}</button> : <div className="co-sub">{inner}</div>;
}

function Half({ icon, title, sub, on, onPick }: { icon: LucideIcon; title: string; sub: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`co-half ${on ? 'on' : ''}`} onClick={onPick}>
      <span className="co-half-top"><span className="co-ico" aria-hidden><Icon as={icon} size={22} /></span><span className="co-mark" aria-hidden>{on && <Icon as={Check} size={17} />}</span></span>
      <span className="co-txt"><b>{title}</b><small>{sub}</small></span>
    </button>
  );
}

/** The nine digits after +998. A number that is not complete is not taken: the sheet says so instead of closing. */
function PhoneSheet({ value, onClose, onDone }: { value: string; onClose: () => void; onDone: (v: string) => void }) {
  const [digits, setDigits] = useState(() => localDigits(value));
  const [bad, setBad] = useState(false);
  const done = () => {
    const full = normalizePhone(digits);
    if (!full) { haptic.error(); setBad(true); return; }
    onDone(formatPhone(full));
  };
  return (
    <FlowSheet title={t('Telefon raqamingiz')} onClose={onClose}>
      <form className="fsheet-acts" style={{ gap: 14 }} noValidate onSubmit={e => { e.preventDefault(); done(); }}>
        <label className={`ffield ${bad ? 'bad' : ''}`}>
          <span aria-hidden>+998</span>
          <input className="mono" type="tel" inputMode="tel" autoComplete="tel-national" autoFocus placeholder="90 123 45 67" aria-label={t('Telefon raqami')} aria-invalid={bad}
            value={groupPhone(digits)} onChange={e => { setBad(false); setDigits(localDigits(e.target.value)); }} />
        </label>
        {bad
          ? <p className="ferr" role="alert">{t('Raqam to‘liq emas. Masalan: 90 123 45 67')}</p>
          : <p className="fsheet-p" style={{ fontSize: 15 }}>{t('Kuryer va restoran shu raqamga qo‘ng‘iroq qiladi')}</p>}
        <FlowButton label={t('Tayyor')} onClick={done} />
      </form>
    </FlowSheet>
  );
}
