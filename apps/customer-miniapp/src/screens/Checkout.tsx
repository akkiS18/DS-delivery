import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, ChevronLeft, ChevronRight, CircleCheck, CreditCard, Footprints, MapPin, ShoppingBag, ShoppingBasket, Smartphone, Truck } from 'lucide-react';
import { Fold, PayTile, Tile } from '../components/Choice';
import { LocationPicker } from '../components/LocationPicker';
import { roundPoint, type MapState } from '../lib/mapConfig';
import { locateBest } from '../lib/locate';
import { PlatformLine, TaxiFareBox } from '../components/PriceLines';
import { Button, Empty, Icon, Sheet, Spinner, StickyAction } from '../components/ui';
import { api, ApiError, type CheckoutBody } from '../lib/api';
import { cartView } from '../lib/cart';
import { autoAddress } from '../lib/landmarks';
import { describeCheckoutError, type Described } from '../lib/checkoutErrors';
import { courierCheckoutState } from '../lib/courierCheckout';
import { newKey, som } from '../lib/format';
import { mediaUrl } from '../lib/platform';
import { effectiveMethod, methodChoices } from '../lib/payMethod';
import { deliveryChosen, keepTaxi } from '../lib/taxi';
import type { CourierQuote, Nearby, PaymentMethod, PaymentOptions, TaxiOption } from '../lib/types';
import type { Route } from '../lib/router';
import { haptic } from '../lib/telegram';
import { checkoutReady, formatPhone, hasErrors, normalizePhone, validateAddress } from '../lib/validation';
import { useApp } from '../state';
import { t } from '../i18n';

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
  const { cart, dispatch, profile, refreshProfile, toast } = useApp();
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [text, setText] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const autoText = useRef<string | null>(null); // the address text the map filled in last (replaced on the next pin until the customer edits it)
  const [mapState, setMapState] = useState<MapState>('loading');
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
  const [touched, setTouched] = useState(false);
  const [sheet, setSheet] = useState<'address' | 'phone' | null>(null); // address and phone are edited in a sheet opened from their row
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<Described | null>(null);
  // The "taxi fare is separate" question that comes before every order (card and cash alike): open = waiting for "Ha" or "Ortga".
  const [asking, setAsking] = useState(false);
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
        const can = q.ok && q.walkingAvailable === true;
        setWalkingAvailable(can);
        if (!can) setWalk(false);
        const canPick = q.ok && q.pickupAvailable === true;
        setPickupAvailable(canPick);
        setPickupAddress(q.ok ? q.pickupAddress ?? null : null);
        if (!canPick) setPickup(false);
      }, () => { if (ac.signal.aborted) return; setQuoted(true); setCourierQuote(null); setNearby(null); /* no advice: card only, no walking, no pickup */ });
    return () => ac.abort();
  }, [cart.restaurantId, itemsKey, activeCoords?.lat, activeCoords?.lng, quoteTick]);
  const method = effectiveMethod(chosen, payOptions);
  const choices = methodChoices(payOptions);
  const view = cartView(cart);
  const total = view.totalSom;
  const walkOffered = walkingAvailable && ((taxiOptions !== null && taxiOptions.length > 0) || Boolean(courierQuote?.modeEnabled));
  // Next door there is no courier at all (owner 2026-12-12), unless the restaurant offers neither walking nor pickup: the order must stay possible.
  const carriers = !(nearby && (walkOffered || pickupAvailable));
  const courierState = courierCheckoutState({
    courierQuote,
    pickup,
    walk,
    courierPicked: courierPicked && carriers,
    foodTotalSom: total,
    hasTaxiOptions: (taxiOptions?.length ?? 0) > 0,
  });

  const signature = useMemo(() => `${cart.restaurantId}|${itemsKey}|${pickup ? 'pickup' : courierState.useCourier ? `courier:${courierState.courierPrice}` : taxiId ?? ''}|${method}|${walk ? 'walk' : ''}`, [cart.restaurantId, itemsKey, taxiId, method, walk, pickup, courierState.useCourier, courierState.courierPrice]);

  if (cart.lines.length === 0) return <div className="page"><Empty icon={<Icon as={ShoppingBasket} size={44} />} title={t('Savat bo‘sh')} action={<Button onClick={() => go({ name: 'home' })}>{t('Restoranlar')}</Button>} /></div>;
  if (!profile) return <div className="page"><Spinner /></div>;

  const newErrors = selected === 'new' ? validateAddress({ addressText: text, lat: coords?.lat ?? null, lng: coords?.lng ?? null }) : {};
  const phone = normalizePhone(phoneInput);
  // A pickup needs only the phone: the customer gives no address and books no taxi.
  const ready = pickup ? checkoutReady({ addressText: 'pickup', phone }) : checkoutReady({ addressText: selected === 'new' ? text : savedAddress?.addressText ?? null, phone });
  // Nothing is pre-selected: until a tile is tapped the order button takes the customer to the choice instead of placing the order.
  const chosenDelivery = deliveryChosen({ pickup, walk, carriers, courierOffered: courierState.courierPrice !== null, courierPicked, taxiId });
  // A new address needs a spot on the map (courier zone pricing and taxi navigation use it). Only when the map itself cannot be shown does text stand alone.
  const needPin = !pickup && selected === 'new' && mapState !== 'failed' && !coords;
  const addressBad = !pickup && selected === 'new' && hasErrors(newErrors);
  const canSubmit = ready.ok && !addressBad && !needPin && !submitting && !(carriers && courierState.deliveryBlocked) && chosenDelivery;

  const addressValue = selected === 'new' ? text.trim() : savedAddress ? `${savedAddress.label} • ${savedAddress.addressText}` : '';
  const addressProblem = (selected === 'new' && hasErrors(newErrors)) || ready.missing.includes('address') ? t('Manzilni kiriting') : needPin ? t('Xaritada joyni belgilang') : '';

  const missingText = [
    !chosenDelivery ? t('Yetkazish usulini tanlang') : '',
    ready.missing.includes('address') || addressBad ? t('Manzilni kiriting') : '',
    needPin || (courierState.deliveryBlocked && courierState.courierNeedsPoint) ? t('Xaritada joyni belgilang') : '',
    ready.missing.includes('phone') ? t('Telefon raqamini kiriting') : '',
    courierState.deliveryBlocked && courierState.courierClosed ? t('Hozir bo‘sh kuryer yo‘q') : '',
  ].filter(Boolean).join(' • ');
  const stickyHint = touched && !canSubmit && missingText
    ? missingText
    : !chosenDelivery ? t('Yetkazish usulini tanlang') : method === 'CASH'
      ? (pickup ? t('Restoran tasdiqlagach taom tayyorlanadi, pulni kassada berasiz') : walk ? t('Restoran tasdiqlagach taom tayyorlanadi, pulni taomni olganda berasiz') : t('Restoran tasdiqlagach taom tayyorlanadi, pulni kuryerga berasiz'))
      : t('Keyingi ekranda restoran kartasiga o‘tkazma qilasiz');

  const locate = () => {
    if (!navigator.geolocation) { toast(t('Joylashuvni aniqlab bo‘lmadi')); return; }
    locateBest({
      onFix: (fix, last) => { setCoords(roundPoint(fix)); if (last) toast(t('Joylashuv qo‘shildi')); },
      onProblem: p => toast(p === 'denied' ? t('Joylashuvga ruxsat berilmadi') : t('Joylashuvni aniqlab bo‘lmadi')),
    });
  };

  const goToDelivery = () => window.setTimeout(() => document.getElementById('co-delivery')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  const pick = (what: 'pickup' | 'walk' | 'courier' | { taxi: string }) => {
    setPickup(what === 'pickup'); setWalk(what === 'walk'); setCourierPicked(what === 'courier');
    setTaxiId(typeof what === 'object' ? what.taxi : null);
  };

  const submit = async () => {
    setTouched(true);
    if (busy.current) return;   // a ref, not just state: two taps in the same frame still send one request
    if (!canSubmit) {
      // Not silently disabled: say what is missing and take the customer to it.
      // The delivery choice comes first (a pickup needs no address). Address and phone live in sheets: open the one that is missing.
      const pointFirst = courierState.deliveryBlocked && courierState.courierNeedsPoint; // the DS courier is offered only once the pin is set
      if (!chosenDelivery && !pointFirst) {
        const none = taxiOptions !== null && taxiOptions.length === 0 && courierState.courierPrice === null && !walkOffered && !pickupAvailable;
        haptic.error();
        toast(none ? t('Hozir yetkazib beradigan kuryer yo‘q. Birozdan keyin urinib ko‘ring.') : t('Yetkazish usulini tanlang'));
        goToDelivery();
      } else if (addressBad || ready.missing.includes('address') || needPin || (courierState.deliveryBlocked && courierState.courierNeedsPoint)) setSheet('address');
      else if (ready.missing.includes('phone')) setSheet('phone');
      else if (courierState.deliveryBlocked) goToDelivery();
      return;
    }
    if (pickup || courierState.useCourier) { void place(); return; } // fixed courier fee / pickup: no "the taxi fare is separate" question
    setAsking(true); // the order is placed by place(), after the customer has seen that the taxi fare is separate and said "Ha"
  };

  const place = async () => {
    setAsking(false);
    if (busy.current) return;
    busy.current = true; setSubmitting(true); setProblem(null);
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
            ? { deliveryPreference: 'COURIER' as const, expectedDeliveryFeeSom: courierState.courierPrice }
            : {}),
    };
    try {
      const { order } = await api.createOrder(body);
      forgetKey(); haptic.success();
      dispatch({ type: 'clear' });
      void refreshProfile();
      go({ name: 'order', id: order.id }, { replace: true });
    } catch (e) {
      haptic.error();
      const d = describeCheckoutError(e);
      if (d.kind === 'PRICE' && d.pricing) dispatch({ type: 'pricing', pricing: d.pricing });
      if (d.kind === 'PRICE' && d.currentLines) dispatch({ type: 'reprice', lines: d.currentLines.filter(l => !l.free && !l.packaging).map(l => ({ productId: l.productId, unitSom: l.baseUnitSom ?? l.unitSom })) });
      if (d.kind === 'PRICE' || d.kind === 'NO_COURIER') setQuoteTick(n => n + 1);
      if (d.kind === 'UNAVAILABLE' && d.unavailableIds?.length) dispatch({ type: 'drop', productIds: d.unavailableIds });
      if (d.kind === 'NO_TAXI') { setTaxiId(null); loadTaxis(); } // the chosen service went away: show the current list
      if (d.kind === 'NO_PICKUP') { setPickup(false); setPickupAvailable(false); } // switched off meanwhile: choose a delivery
      setProblem(d);
      if (!(e instanceof ApiError) || e.code === 'NARX_OZGARGAN') { /* the key is kept: nothing was created */ }
    } finally { busy.current = false; setSubmitting(false); }
  };

  const services = courierState.hideTaxi ? [] : taxiOptions ?? [];
  const carrierTiles = !carriers || !quoted ? [] : [
    ...(courierState.courierPrice !== null
      ? [<Tile key="ds" icon={Truck} title={t('DS kuryer')} sub={t('Qat’iy narx: {sum}', { sum: som(courierState.courierPrice) })} on={courierState.useCourier} onPick={() => pick('courier')} />] : []),
    // A taxi service is always shown as "Kuryer", never by its company name (owner 2026-12-12); several of them are numbered.
    ...services.map((opt, i) => (
      <Tile key={opt.id} icon={Truck} title={services.length > 1 ? `${t('Kuryer')} ${i + 1}` : t('Kuryer')} sub={t('Haqi alohida')} on={!walk && !pickup && taxiId === opt.id} onPick={() => pick({ taxi: opt.id })} />
    )),
  ];
  const freeTiles = [
    ...(walkOffered ? [<Tile key="walk" icon={Footprints} title={t('Piyoda')} sub={t('Restoran rozi bo‘lsa, haq yo‘q')} on={walk} onPick={() => pick('walk')} />] : []),
    ...(pickupAvailable ? [<Tile key="pickup" icon={ShoppingBag} title={t('O‘zim olib ketaman')} sub={t('Restorandan, haq yo‘q')} on={pickup} onPick={() => pick('pickup')} />] : []),
  ];

  return (
    <>
      <header className="screen-head">
        <button type="button" className="round-back" onClick={() => go({ name: 'cart' })} aria-label={t('Ortga')}><ChevronLeft size={22} strokeWidth={2.2} aria-hidden /></button>
        <h1 className="grow">{t('Rasmiylashtirish')}</h1>
      </header>
    <div className="page co-page" style={{ paddingTop: 4 }}>

      <section className="card inforows" aria-label={pickup ? t('Olib ketish manzili') : t('Yetkazish manzili')}>
        {pickup ? (
          <div className="inforow" id="co-address">
            <span className="inforow-ico" aria-hidden><Icon as={ShoppingBag} size={22} /></span>
            <span className="inforow-body">
              <span className="inforow-lbl">{t('Olib ketish manzili')}</span>
              <span className="inforow-val">{pickupAddress ? `${cart.restaurantName} • ${pickupAddress}` : cart.restaurantName}</span>
            </span>
          </div>
        ) : (
        <button type="button" id="co-address" className="inforow" onClick={() => setSheet('address')}>
          <span className="inforow-ico" aria-hidden><Icon as={MapPin} size={22} /></span>
          <span className="inforow-body">
            <span className="inforow-lbl">{t('Yetkazish manzili')}</span>
            <span className={`inforow-val ${addressValue ? '' : 'empty'}`}>{addressValue || t('Manzilni kiriting')}</span>
            {touched && addressProblem && <span className="err">{addressProblem}</span>}
          </span>
          <Icon as={ChevronRight} size={20} className="inforow-chev" />
        </button>
        )}
        <span className="inforow-sep" aria-hidden />
        <button type="button" id="co-phone" className="inforow" onClick={() => setSheet('phone')}>
          <span className="inforow-ico" aria-hidden><Icon as={Smartphone} size={22} /></span>
          <span className="inforow-body">
            <span className="inforow-lbl">{t('Telefon raqami')}</span>
            <span className={`inforow-val mono ${phone || phoneInput.trim() ? '' : 'empty'}`}>{phone ? formatPhone(phone) : phoneInput.trim() || t('Telefon raqamini kiriting')}</span>
            {touched && !phone && <span className="err">{t('Telefon raqamini to‘g‘ri kiriting (masalan, 90 123 45 67)')}</span>}
          </span>
          <Icon as={ChevronRight} size={20} className="inforow-chev" />
        </button>
      </section>

      {sheet === 'address' && (
      <Sheet title={t('Yetkazish manzili')} onClose={() => setSheet(null)}>
      <div className="stack">
        {addresses.map(a => (
          <label key={a.id} className={`pickcard ${selected === a.id ? 'on' : ''}`}>
            <input type="radio" name="addr" checked={selected === a.id} onChange={() => setSelected(a.id)} />
            <div className="grow">
              <div className="bold">{a.label}{a.isDefault && <span className="badge" style={{ marginLeft: 8 }}>{t('Asosiy manzil')}</span>}</div>
              <div className="sub small">{a.addressText}</div>
            </div>
          </label>
        ))}
        <label className={`pickcard ${selected === 'new' ? 'on' : ''}`}>
          <input type="radio" name="addr" checked={selected === 'new'} onChange={() => setSelected('new')} />
          <span className="bold">{t('+ Yangi manzil')}</span>
        </label>
        {selected === 'new' && (
          <div className="card stack">
            <div className="field"><label htmlFor="adr">{t('Manzil')}</label>
              <textarea id="adr" className={`input ${touched && newErrors.addressText ? 'invalid' : ''}`} rows={3} value={text} maxLength={500} onChange={e => setText(e.target.value)} placeholder={t('Ko‘cha, uy, kvartira, mo‘ljal')} />
              {touched && newErrors.addressText && <div className="err">{newErrors.addressText}</div>}</div>
            {mapState !== 'failed'
              ? <LocationPicker value={coords} onState={setMapState} onPick={(p, hint) => {
                  setCoords(p);
                  const next = autoAddress(text, autoText.current, hint);
                  if (next !== null) { setText(next); autoText.current = next || null; }
                }} />
              : <Button variant="secondary" onClick={locate}><Icon as={coords ? CircleCheck : MapPin} />{coords ? t('Joylashuv qo‘shildi') : t('Joylashuvni qo‘shish (ixtiyoriy)')}</Button>}
            <label className="switchrow"><span>{t('Keyingi buyurtmalar uchun saqlash')}</span><input type="checkbox" role="switch" checked={save} onChange={e => setSave(e.target.checked)} /><span className="switch" aria-hidden /></label>
          </div>
        )}
        <Button onClick={() => setSheet(null)}>{t('Tayyor')}</Button>
      </div>
      </Sheet>
      )}

      {sheet === 'phone' && (
      <Sheet title={t('Telefon raqami')} onClose={() => setSheet(null)}>
      <div className="stack">
        <div className="field">
          <input className={`input ${touched && !phone ? 'invalid' : ''}`} inputMode="tel" autoComplete="tel" placeholder="+998 90 123 45 67" value={phoneInput}
            onChange={e => { phoneEdited.current = true; setPhoneInput(e.target.value); }} aria-label={t('Telefon raqami')} />
          {touched && !phone && <div className="err">{t('Telefon raqamini to‘g‘ri kiriting (masalan, 90 123 45 67)')}</div>}
        </div>
        <Button onClick={() => setSheet(null)}>{t('Tayyor')}</Button>
      </div>
      </Sheet>
      )}

      <section className="stack" id="co-delivery" aria-label={t('Yetkazish usuli')}>
        <h2 className="co-h">{t('Yetkazish usuli')}</h2>
        {(!quoted || (carriers && !courierState.hideTaxi && taxiOptions === null && !taxiFailed)) && <Spinner />}
        {carriers && !courierState.hideTaxi && taxiFailed && !pickup && <div className="banner warn" role="alert">{t('Kuryer xizmatini yuklab bo‘lmadi.')} <Button small variant="secondary" onClick={loadTaxis}>{t('Qayta urinish')}</Button></div>}
        {carriers && !courierState.hideTaxi && !courierState.courierMode && taxiOptions !== null && taxiOptions.length === 0 && !pickup && <div className="banner warn" role="alert">{t('Hozir yetkazib beradigan kuryer yo‘q. Birozdan keyin urinib ko‘ring.')}</div>}
        {carriers && courierState.courierClosed && !pickup && (
          <div className="banner warn" role="alert">{t('Hozir kuryer yo‘q. Olib ketish yoki piyoda yetkazishni tanlashingiz mumkin.')}</div>
        )}
        {courierState.courierNeedsPoint && !pickup && !walk && (
          <div className="banner warn" role="note">
            {t('DS kuryer narxini hisoblash uchun xaritada manzil nuqtasini belgilang.')}
            {selected !== 'new' && <div style={{ marginTop: 8 }}><Button small variant="secondary" onClick={() => { setSelected('new'); setSheet('address'); }}>{t('Xaritada belgilash')}</Button></div>}
          </div>
        )}
        {nearby && !carriers && (
          <div className="banner notice" role="note">
            <Icon as={Footprints} size={22} />
            <div>
              <strong>{t('Restoran yaqin: {m} m, piyoda taxminan {n} daqiqa', { m: nearby.meters, n: nearby.walkMinutes })}</strong>
              {walkOffered && pickupAvailable && <div>{t('O‘zingiz olib ketishingiz yoki restoran piyoda olib borishi mumkin.')}</div>}
            </div>
          </div>
        )}
        {(carrierTiles.length > 0 || freeTiles.length > 0) && (
          <div className={`tiles ${carrierTiles.length + freeTiles.length === 2 ? 'two' : ''} ${touched && !chosenDelivery ? 'need' : ''}`} role="radiogroup" aria-label={t('Yetkazish usuli')}>
            {carrierTiles}{freeTiles}
          </div>
        )}
        {touched && !chosenDelivery && <div className="err" role="alert">{t('Yetkazish usulini tanlang')}</div>}
      </section>

      {choices.cash && (
        <section className="stack" aria-label={t('To‘lov usuli')}>
          <h2 className="co-h">{courierState.useCourier ? t('To‘lov usuli') : t('Taom uchun to‘lov')}</h2>
          <div className="paytiles" role="radiogroup" aria-label={t('To‘lov usuli')}>
            {choices.card && <PayTile icon={CreditCard} title={t('Karta')} sub={choices.cardBusy ? t('Navbat bo‘lishi mumkin') : t('Kartaga o‘tkazma')} on={method === 'CARD'} onPick={() => setChosen('CARD')} />}
            <PayTile icon={Banknote} title={t('Naqd pul')} sub={pickup ? t('Kassada to‘laysiz') : walk || !chosenDelivery ? t('Taomni olganda') : t('Kuryerga berasiz')} on={method === 'CASH'} onPick={() => setChosen('CASH')} />
          </div>
        </section>
      )}

      <section className="receipt" aria-label={t('Buyurtma xulosasi')}>
       <div className="receipt-top">
        <h2 className="co-h" style={{ fontSize: 17 }}>{cart.restaurantName}</h2>
        {view.lines.map(l => <div key={l.productId} className="row between small"><span className="grow">{l.quantity} × {l.name}{l.freeQty > 0 ? ` (${t('{n} ta bepul', { n: l.freeQty })})` : ''}</span><span className="mono">{som(l.subtotalSom)}</span></div>)}
        {view.extras.map(x => <div key={x.productId} className="row between small" style={{ gap: 8 }}>{x.imageUrl && <img className="pack-icon sm" src={mediaUrl(x.imageUrl, 160) ?? ''} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}<span className="grow">{x.quantity} × {x.name}</span><span className="mono">{som(x.subtotalSom)}</span></div>)}
        {view.dealSavedSom > 0 && <div className="row between small saved"><span>{t('Aksiya chegirmasi')}</span><span className="mono">−{som(view.dealSavedSom)}</span></div>}
        {view.promoSavedSom > 0 && <div className="row between small saved"><span>{t('Aksiya (1+1)')}</span><span className="mono">−{som(view.promoSavedSom)}</span></div>}
        <PlatformLine pricing={view.pricing} />
        {courierState.useCourier && courierState.courierPrice !== null && (
          <div className="row between small"><span>{t('DS kuryer')}</span><span className="mono">{som(courierState.courierPrice)}</span></div>
        )}
        <Fold title={t('Qo‘shimcha')}>
          {pickup
            ? <p className="sub small">{t('Buyurtmani restorandan o‘zingiz olib ketasiz: kuryer chaqirilmaydi. Tayyor bo‘lganda xabar beramiz.')}</p>
            : courierState.useCourier && courierState.courierPrice !== null
              ? <p className="sub small">{t('Yetkazib berish DS kuryer orqali ({sum}), narxi qat’iy.', { sum: som(courierState.courierPrice) })}</p>
              : <TaxiFareBox walk={walk && walkingAvailable} />}
          <p className="sub small">{method === 'CASH'
            ? (pickup ? t('Naqd to‘lov: restoran tasdiqlagach taom tayyorlanadi, pulni olib ketayotganda kassaga berasiz.') : courierState.useCourier ? t('Naqd to‘lov: taom va yetkazish haqini buyurtmani olganda kuryerga berasiz.') : walk || !chosenDelivery ? t('Naqd to‘lov: restoran tasdiqlagach taom tayyorlanadi, pulni taomni olganda berasiz.') : t('Naqd to‘lov: restoran tasdiqlagach taom tayyorlanadi, pulni yetkazib berganda kuryerga berasiz.'))
            : courierState.useCourier ? t('Karta bilan to‘lovga taom va yetkazish haqi kiradi. Keyingi qadam — to‘lov.') : t('Taom uchun to‘lov to‘g‘ridan-to‘g‘ri restoranga. Keyingi qadam — to‘lov.')}</p>
        </Fold>
       </div>
       <div className="receipt-notch" aria-hidden><i /></div>
       <div className="receipt-total">
         <span className="bold">{pickup ? t('Jami') : courierState.useCourier ? (method === 'CASH' ? t('Kuryerga beriladi') : t('Jami (yetkazish bilan)')) : t('Jami (yetkazishdan tashqari)')}</span>
         <span className="receipt-sum mono">{som(courierState.grandTotalSom)}</span>
       </div>
      </section>

      {problem && (
        <div className={`banner ${problem.kind === 'PRICE' ? 'warn' : 'bad'}`} role="alert">
          {problem.message}
          {problem.kind === 'PRICE' && <div style={{ marginTop: 8 }}><strong>{t('Yangi summani tasdiqlash uchun tugmani qayta bosing.')}</strong></div>}
          {problem.kind === 'CASH' && <div style={{ marginTop: 8 }}><Button small variant="secondary" onClick={() => { setChosen('CARD'); setProblem(null); }}>{t('Karta bilan to‘lash')}</Button></div>}
          {problem.kind === 'UNAVAILABLE' && <div style={{ marginTop: 8 }}><Button small variant="secondary" onClick={() => go({ name: 'cart' })}>{t('Savatga qaytish')}</Button></div>}
        </div>
      )}

      {asking && (
        <Sheet title={t('Kuryer haqi alohida')} onClose={() => setAsking(false)}>
          <div className="stack">
            <div className="banner warn notice" role="note">
              <Icon as={Truck} size={22} />
              <div>
                <strong>{t('Taom narxi {sum}. Yetkazib berish (kuryer) haqi bunga kirmaydi.', { sum: som(total) })}</strong>
                <div>{t('Taomni olgach, yetkazish haqini kuryerga alohida to‘laysiz. Narxni kuryer xizmati aytadi.')}</div>
                {walk && walkingAvailable && <div>{t('Restoran piyoda olib borishga rozi bo‘lsa, kuryer haqi olinmaydi; rozi bo‘lmasa, kuryer olib boradi va haq to‘lanadi.')}</div>}
                {method === 'CASH' && <div>{t('Taom pulini ({sum}) esa naqd holda kuryerga berasiz.', { sum: som(total) })}</div>}
              </div>
            </div>
            <Button onClick={() => void place()}>{t('Ha, tushundim')}</Button>
            <Button variant="secondary" onClick={() => setAsking(false)}>{t('Ortga')}</Button>
          </div>
        </Sheet>
      )}

      <StickyAction tone={touched && !canSubmit ? 'bad' : 'soft'} hint={stickyHint}>
        <Button loading={submitting} onClick={() => void submit()}>
          <span className="btn-split"><span>{method === 'CASH' ? t('Buyurtma berish') : problem?.kind === 'PRICE' ? t('Yangi narxda to‘lovga o‘tish') : t('To‘lovga o‘tish')}</span><span className="mono">{som(courierState.grandTotalSom)}</span></span>
        </Button>
      </StickyAction>
    </div>
    </>
  );
}
