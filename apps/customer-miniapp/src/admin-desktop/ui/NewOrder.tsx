import { useEffect, useMemo, useRef, useState } from 'react';
import { addressHint, autoAddress } from '../../lib/landmarks';
import { roundPoint, TOWN_CENTER, type LatLng } from '../../lib/mapConfig';
import { firstWeight, gramsText, looseName, stepValue } from '../../lib/weight';
import { failText } from '../core/errors';
import { dayOf, num, phoneShort, road, som, waitClock } from '../core/format';
import { billOf, createBody, CUSTOM_MAX, CUSTOM_MIN, extras, findProducts, indexMenu, issueText, lineSom, missingOf, payNow, paysOf, phoneOf, quoteBody, wayNow, waysOf, type AdminQuote, type Custom, type Form, type Indexed, type Line, type Pay, type Spot, type Way } from '../core/newOrder';
import type { State, Store } from '../core/store';
import type { CustomerProfile, Directory, DirectoryRow, Menu, Prepared } from '../core/types';
import { Icon } from './icons';
import { LiveMap, loadPlaces, type Place } from './map';
import { Avatar, IconButton, Kbd, Pick, useEsc, useKeys, usePoll } from './parts';

const WAYS: ReadonlyArray<readonly [Way, string]> = [['COURIER', 'DS kuryer'], ['TAXI', 'Taksi'], ['WALK_OK', 'Restoran özi'], ['PICKUP', 'Olib ketadi']];
const PAYS: ReadonlyArray<readonly [Pay, string]> = [['CASH', 'Naqd'], ['CARD', 'Karta']];
const SMALL = { top: 34, bottom: 22, left: 58, right: 44 };
const GRAMS = { kg: 'kg', g: 'g' };

/** One map for both jobs: the small picture of the way, and the big one where a new place is marked. */
function SpotMap({ shop, spot, big, onBig, onPicked }: { shop: { id: string; name: string; lat: number; lng: number } | null; spot: Spot | null; big: boolean; onBig: () => void; onPicked: (p: LatLng) => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LiveMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const on = useRef({ onBig, onPicked });
  on.current = { onBig, onPicked };
  useEffect(() => {
    const m = new LiveMap({ order: () => on.current.onBig(), shop: () => on.current.onBig(), ground: () => on.current.onBig(), picked: p => on.current.onPicked(p) }, SMALL);
    map.current = m;
    m.start(box.current!).then(() => setReady(true), e => { console.warn('[map]', e); setFailed(true); });
    return () => { m.stop(); map.current = null; };
  }, []);
  const lat = spot?.lat ?? null, lng = spot?.lng ?? null;
  useEffect(() => {
    if (!ready) return;
    map.current?.draw({ shops: shop ? [{ ...shop, count: 1 }] : [], couriers: [], orders: lat !== null && lng !== null && !big ? [{ code: 'Mijoz', lat, lng, from: shop, urgent: false, selected: true }] : [] });
    if (big) return;
    const t = setTimeout(() => map.current?.fitAll(), 60); // after the box has its size again
    return () => clearTimeout(t);
  }, [ready, shop?.id, lat, lng, big]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!big || !ready) return;
    const t = setTimeout(() => map.current?.pick(lat !== null && lng !== null ? { lat, lng } : shop ?? TOWN_CENTER), 60);
    return () => { clearTimeout(t); map.current?.pick(null); };
  }, [big, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="spotmap"><div className="map" ref={box} />{failed && <p className="empty mid">Xarita oçilmadi.</p>}</div>;
}

export interface NewOrderProps { store: Store; s: State; on: boolean; target: { id: string; n: number } | null; say: (t: string) => void; onClose: () => void; onMade: (code: string) => void }

export function NewOrder({ store, s, on, target, say, onClose, onMade }: NewOrderProps): JSX.Element {
  const [who, setWho] = useState<CustomerProfile | null>(null);
  const [find, setFind] = useState('');
  const [people, setPeople] = useState<{ q: string; list: DirectoryRow[] } | null>(null);
  const [phone, setPhone] = useState('');
  const [spot, setSpot] = useState<Spot | null>(null);
  const [own, setOwn] = useState(false); // the place is not one of the earlier ones
  const auto = useRef<string | null>(null);
  const [big, setBig] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [shopId, setShopId] = useState('');
  const [menu, setMenu] = useState<Indexed[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [custom, setCustom] = useState<Custom[]>([]);
  const [dish, setDish] = useState('');
  const [at, setAt] = useState(0);
  const [cName, setCName] = useState('');
  const [cPrice, setCPrice] = useState('');
  const [way, setWay] = useState<Way | null>(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [quote, setQuote] = useState<{ key: string; q: AdminQuote } | null>(null);
  const [again, setAgain] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [old, setOld] = useState(false);
  const [now, setNow] = useState(Date.now);
  const sent = useRef<{ body: string; key: string } | null>(null);
  const people1 = useRef<HTMLInputElement>(null), dishes = useRef<HTMLInputElement>(null), nextKey = useRef(1);

  const waiting = usePoll<{ prepared: Prepared[] }>(x => store.api.get(x), '/new-order/prepared', 6000, s.phase === 'in');
  const prepared = (waiting.data?.prepared ?? []).filter(p => p.status === 'WAITING' || now - Date.parse(p.createdAt) < 3_600_000).slice(0, 3);
  useEffect(() => { if (!prepared.some(p => p.status === 'WAITING')) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); });
  const states = useRef<Map<string, Prepared['status']> | null>(null);
  useEffect(() => {
    if (!waiting.data) return;
    const before = states.current;
    states.current = new Map(waiting.data.prepared.map(p => [p.id, p.status]));
    for (const p of waiting.data.prepared) if (before?.get(p.id) === 'WAITING' && p.status !== 'WAITING' && p.status !== 'CANCELLED') {
      const name = p.customerName ?? 'Mijoz';
      say(p.status === 'CONFIRMED' ? `${name} tasdiqladi: ${p.orderCode ?? ''} restoranga ötdi` : p.status === 'DECLINED' ? `${name}: buyurtma kerak emas dedi` : `${name} javob bermadi, buyurtma bekor böldi`);
      if (p.status === 'CONFIRMED') void store.refresh();
    }
  }, [waiting.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (waiting.status === 404) setOld(true); else if (waiting.status === 200) setOld(false); }, [waiting.status]);

  useEffect(() => { void loadPlaces().then(setPlaces); }, []);
  const choose = async (id: string): Promise<void> => {
    setPeople(null); setFind(''); setError(null);
    const r = await store.api.get<CustomerProfile>(`/customers/${id}/profile`);
    if (!r.ok) { setError(failText(r)); return; }
    setWho(r.data); setPhone(''); setPay(null); setOwn(false);
    const p = r.data.places[0];
    setSpot(p ? { text: p.text, lat: p.lat, lng: p.lng } : null);
    setTimeout(() => dishes.current?.focus(), 0);
  };
  useEffect(() => { if (target) void choose(target.id); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (on && !who) people1.current?.focus(); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = find.trim();
  useEffect(() => {
    if (wanted.replace(/\D/g, '').length < 4 && !/\p{L}{2}/u.test(wanted)) { setPeople(null); return; }
    let live = true;
    const t = setTimeout(() => void store.api.get<Directory>(`/customers/directory?${new URLSearchParams({ q: wanted.slice(0, 60) })}`).then(r => { if (!live) return; if (r.ok) setPeople({ q: wanted, list: r.data.customers.slice(0, 7) }); else setError(failText(r)); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [wanted, store]);

  useEffect(() => {
    setMenu(null);
    if (!shopId) return;
    let live = true;
    void store.api.get<Menu>(`/new-order/menu/${shopId}`).then(r => { if (live) { if (r.ok) setMenu(indexMenu(r.data.products)); else setError(failText(r)); } });
    return () => { live = false; };
  }, [shopId, store]);
  const found = useMemo(() => findProducts(menu ?? [], dish), [menu, dish]);
  const quick = useMemo(() => extras(menu ?? [], new Set(lines.map(l => l.product.id))), [menu, lines]);
  const cur = Math.min(at, found.length - 1);
  const add = (p: Indexed): void => {
    if (!p.isAvailable) { say(`${p.name}: hozir sotuvda yöq`); return; }
    setError(null); setDish(''); setAt(0);
    setLines(x => { const have = x.find(l => l.product.id === p.id);
      return have ? x.map(l => (l !== have ? l : l.weight ? { ...l, weight: { ...l.weight, value: stepValue(l.weight, 1) ?? l.weight.value } } : { ...l, quantity: Math.min(30, l.quantity + 1) })) : [...x, { product: p, quantity: 1, weight: p.weight ? firstWeight(p) : null }]; });
  };
  const change = (id: string, dir: 1 | -1): void => setLines(x => x.flatMap(l => {
    if (l.product.id !== id) return [l];
    if (l.weight) { const v = stepValue(l.weight, dir); return v === null ? [] : [{ ...l, weight: { ...l.weight, value: v } }]; }
    const n = l.quantity + dir;
    return n < 1 ? [] : [{ ...l, quantity: Math.min(30, n) }];
  }));
  const cSom = Number(cPrice.replace(/\D/g, ''));
  const cOk = cName.trim().length >= 2 && cSom >= CUSTOM_MIN && cSom <= CUSTOM_MAX;
  const addCustom = (): void => { if (!cOk) return; setCustom(x => [...x, { key: nextKey.current++, name: cName.trim(), priceSom: cSom, quantity: 1 }]); setCName(''); setCPrice(''); };

  const form: Form = { customerId: who?.id ?? '', phone: phoneOf(phone), restaurantId: shopId, lines, custom, spot, way, pay };
  const ask = quoteBody(form);
  const askKey = ask ? JSON.stringify(ask) : '';
  useEffect(() => {
    if (!askKey) return;
    let live = true;
    const t = setTimeout(() => void store.api.post<AdminQuote>('/new-order/quote', JSON.parse(askKey)).then(r => { if (!live) return; if (r.ok) setQuote({ key: askKey, q: r.data }); else setError(failText(r)); }), 200);
    return () => { live = false; clearTimeout(t); };
  }, [askKey, again, store]);
  // The old price stays readable (grey) while the new one is on its way, but nothing can be sent with it.
  const q = askKey && quote ? quote.q : null, sure = quote?.key === askKey ? q : null;
  const ways = waysOf(q), pays = paysOf(q, who), wayOn = wayNow(q, way), payOn = payNow(q, who, pay), bill = billOf(q, wayOn);
  const missing = missingOf(form, sure, who);

  const clear = (): void => { setWho(null); setFind(''); setPhone(''); setSpot(null); setOwn(false); setLines([]); setCustom([]); setWay(null); setPay(null); setQuote(null); setError(null); setDish(''); sent.current = null; auto.current = null; };
  const create = async (): Promise<void> => {
    if (busy || missing || !sure?.ok || !who) return;
    setBusy(true); setError(null);
    // The same form again (the answer was lost) carries the same key: the server finds the order it has already made.
    const plain = JSON.stringify(createBody(form, sure, who, ''));
    if (sent.current?.body !== plain) sent.current = { body: plain, key: crypto.randomUUID() };
    const r = await store.api.post<{ state: 'ORDER'; code: string } | { state: 'WAITING' }>('/new-order', createBody(form, sure, who, sent.current.key));
    setBusy(false);
    if (!r.ok) { setError(r.status === 0 ? 'Javob kelmadi. Yana bir marta bosing: ikkita buyurtma bölib qolmaydi.' : failText(r)); if (r.status) setAgain(n => n + 1); return; }
    const name = who.name ?? 'Mijoz';
    clear();
    if (r.data.state === 'ORDER') { say(`${r.data.code} yaratildi. Mijozga karta raqami bilan xabar boradi`); await store.refresh(); onMade(r.data.code); }
    else { say(`${name}ga tasdiqlaş xabari ketdi`); await waiting.reload(); people1.current?.focus(); }
  };
  const cancel = async (p: Prepared): Promise<void> => { const r = await store.api.post(`/new-order/prepared/${p.id}/cancel`, {}); await waiting.reload(); say(r.ok ? 'Bekor qilindi' : failText(r)); };

  const picked = (raw: LatLng): void => {
    const p = roundPoint(raw), hint = addressHint(places.filter(x => x.tier === 'ds'), p);
    const text = autoAddress(spot && own ? spot.text : '', auto.current, hint);
    if (text !== null) auto.current = text;
    setSpot(x => ({ text: text ?? (own ? x?.text ?? '' : ''), ...p }));
    setOwn(true); setWay(null);
  };
  useEsc(on && (big || dish !== '' || people !== null), () => { if (big) setBig(false); else if (dish) setDish(''); else { setPeople(null); setFind(''); } return true; });
  useKeys(on, e => {
    if (e.key === 'F2') { e.preventDefault(); dishes.current?.focus(); }
    else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); void create(); }
  });

  const point = s.points.find(p => p.id === shopId);
  const shop = point && point.lat !== null && point.lng !== null ? { id: point.id, name: point.name, lat: point.lat, lng: point.lng } : null;
  const shops = s.restaurants.filter(r => r.isActive).sort((a, b) => Number(a.isPaused) - Number(b.isPaused) || a.name.localeCompare(b.name)).map(r => [r.id, r.isPaused ? `${r.name} (yopiq)` : r.name] as const);
  const problem = issueText(q, lines);
  const filled = Boolean(who || lines.length || custom.length || spot);
  const count = (n: number | string, minus: () => void, plus: () => void, name: string): JSX.Element => <span className="count"><button type="button" className="btn square" aria-label={`${name}: kamaytiriş`} onClick={minus}><Icon n="minus" s={16} /></button><b>{n}</b><button type="button" className="btn square" aria-label={`${name}: köpaytiriş`} onClick={plus}><Icon n="plus" s={16} /></button></span>;

  return (
    <section className="page neworder" hidden={!on} aria-label="Yangi buyurtma">
      <header className="bar"><h1>Yangi buyurtma</h1><span className="hintline">Mijoz telefonda gapirayotganda töldiriladi, <Kbd>Tab</Kbd> bilan yurasiz</span><span className="gap" />
        {filled && <button type="button" className="btn small" onClick={() => { clear(); people1.current?.focus(); }}>Tozalaş</button>}
        <button type="button" className="btn small" onClick={onClose}><Icon n="x" s={16} />Yopiş <Kbd>Esc</Kbd></button></header>
      {old && <p className="note wide3"><b>Server hali yangilanmagan</b>Bu bölim serverga yangi versiya çiqqandan keyin işlaydi.</p>}
      <div className="cols">
        <div className="box">
          <h2>1. Mijoz</h2>
          {who ? <div className="person" data-bad={who.blocked}><Avatar name={who.name} /><span className="what"><b>{who.name ?? 'Ismi yozilmagan'}</b><span>{who.phone ? phoneShort(who.phone) : 'telefoni yöq'}{`, ${who.delivered} marta`}</span></span><IconButton n="x" label="Boşqa mijoz" onClick={() => { setWho(null); setSpot(null); setOwn(false); setTimeout(() => people1.current?.focus(), 0); }} /></div>
            : <><label className="lab" htmlFor="who">Telefon yoki ism</label><input id="who" ref={people1} autoComplete="off" placeholder="90 123 45 67" value={find} onChange={e => { setFind(e.target.value); setError(null); }} onKeyDown={e => { if (e.key === 'Enter' && !e.ctrlKey && people?.list[0]) void choose(people.list[0].id); }} />
              {people && <div className="found" role="listbox" aria-label="Topilgan mijozlar">{people.list.map((c, i) => <button key={c.id} type="button" role="option" aria-selected={i === 0} onClick={() => void choose(c.id)}><span className="what"><b>{c.name ?? 'Ismi yozilmagan'}</b><span>{c.phone ? phoneShort(c.phone) : 'telefoni yöq'}{c.blocked ? ', bloklangan' : `, ${c.delivered} marta`}</span></span>{i === 0 && <Kbd>Enter</Kbd>}</button>)}
                {!people.list.length && <p className="empty">Bazada yöq. Mijoz avval ilovaga yoki botga kirişi kerak.</p>}</div>}</>}
          {who?.blocked && <p className="fail">Bu mijoz bloklangan: buyurtma berib bölmaydi.</p>}
          {who && !who.phone && <><label className="lab" htmlFor="phone">Telefon raqami</label><input id="phone" inputMode="tel" placeholder="90 123 45 67" value={phone} onChange={e => setPhone(e.target.value)} /></>}
          {who && <><h3>{who.places.length ? 'Oldingi manzillari' : 'Manzili'}</h3>
            <div className="places" role="radiogroup" aria-label="Manzil">{who.places.slice(0, prepared.length ? 3 : 5).map((p, i) => { const sel = !own && spot?.text === p.text && spot.lat === p.lat; return <button key={i} type="button" role="radio" aria-checked={sel} onClick={() => { setSpot({ text: p.text, lat: p.lat, lng: p.lng }); setOwn(false); setWay(null); }}><Icon n="pin" s={18} /><span className="what"><b title={p.text}>{p.text}</b><span>{[sel && q?.roadM ? road(q.roadM) : '', p.lat === null ? 'xaritada belgilanmagan' : '', p.lastAt ? `oxirgi marta ${dayOf(p.lastAt)}` : ''].filter(Boolean).join(', ')}</span></span></button>; })}</div>
            {own && spot && <><label className="lab" htmlFor="spot">Yangi manzil</label><input id="spot" placeholder="Möljal, köça, uy" maxLength={300} value={spot.text} onChange={e => setSpot({ ...spot, text: e.target.value })} /></>}
            <button type="button" className="btn wide" onClick={() => setBig(true)}><Icon n={own ? 'pin' : 'plus'} s={18} />{own ? 'Joyni özgartiriş' : 'Xaritada yangi joy'}</button></>}
          <span className="gap" />
          {prepared.length > 0 ? <div className="waits"><h3>Mijoz javobi</h3>{prepared.map(p => <div key={p.id} className="waitrow"><span className="what"><b>{p.customerName ?? 'Mijoz'}, {som(p.totalSom + (p.deliveryFeeSom ?? 0))}</b><span>{p.status === 'WAITING' ? `kutilmoqda, ${waitClock((Date.parse(p.expiresAt) - now) / 1000)} qoldi` : p.status === 'CONFIRMED' ? `tasdiqladi, ${p.orderCode ?? ''}` : p.status === 'DECLINED' ? 'kerak emas dedi' : p.status === 'EXPIRED' ? 'javob bermadi' : 'siz bekor qildingiz'}</span></span>
            {p.status === 'WAITING' ? <button type="button" className="btn small" onClick={() => void cancel(p)}>Bekor</button> : p.orderCode && <button type="button" className="btn small" onClick={() => onMade(p.orderCode!)}>Oçiş</button>}</div>)}</div>
            : !who && <p className="hintline">Telefon bazada bölmasa, mijoz avval ilovaga yoki botga kirişi kerak.</p>}
        </div>

        <div className="box">
          <div className="boxhead"><h2>2. Taomlar</h2><Pick label="Restoran" icon="shop" value={shopId} list={shops} onPick={v => { if (v !== shopId) { if (lines.length || custom.length) say('Restoran almaşdi, taomlar tozalandi'); setShopId(v); setLines([]); setCustom([]); setWay(null); setError(null); setTimeout(() => dishes.current?.focus(), 0); } }} /></div>
          <div className="dish"><Icon n="search" s={19} /><input ref={dishes} role="combobox" aria-expanded={found.length > 0} aria-controls="dishes" aria-label="Taom qidiriş" placeholder={!shopId ? 'Avval restoranni tanlang' : menu ? 'Taom nomi, Enter bilan qöşiladi' : 'Menyu yuklanmoqda…'} disabled={!shopId} value={dish} onChange={e => { setDish(e.target.value); setAt(0); }}
            onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(cur + 1, found.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(cur - 1, 0)); } else if (e.key === 'Enter' && !e.ctrlKey && found[cur]) { e.preventDefault(); add(found[cur]!); } }} /><Kbd>F2</Kbd>
            {dish.trim() !== '' && menu && <div className="found" id="dishes" role="listbox">{found.map((p, i) => <button key={p.id} type="button" role="option" tabIndex={-1} aria-selected={i === cur} disabled={!p.isAvailable} onMouseMove={() => setAt(i)} onClick={() => { add(p); dishes.current?.focus(); }}><span className="what"><b>{p.weight ? looseName(p.name) : p.name}</b></span><span>{p.isAvailable ? `${som(p.priceSom)}${p.weight ? '/kg' : ''}` : 'hozir yöq'}</span></button>)}{!found.length && <p className="empty">Menyuda bunday taom yöq. Pastdan qölda qöşiş mumkin.</p>}</div>}</div>
          {quick.length > 0 && <div className="chips">{quick.map(p => <button key={p.id} type="button" onClick={() => add(p)}>+ {p.name}, {num(p.priceSom)}</button>)}</div>}
          <div className="scroll lines">
            {lines.map(l => { const name = l.weight ? looseName(l.product.name) : l.product.name; return <div key={l.product.id} className="dline"><span className="what"><b title={name}>{name}</b><span>{som(l.product.priceSom)}{l.weight ? '/kg' : ''}</span></span>{count(l.weight ? gramsText(l.weight.value, GRAMS) : l.quantity, () => change(l.product.id, -1), () => change(l.product.id, 1), name)}<b>{num(lineSom(l))}</b></div>; })}
            {custom.map(c => <div key={c.key} className="dline"><span className="what"><b title={c.name}>{c.name}</b><span>{som(c.priceSom)}, menyuda yöq</span></span>{count(c.quantity, () => setCustom(x => x.flatMap(y => (y.key !== c.key ? [y] : y.quantity > 1 ? [{ ...y, quantity: y.quantity - 1 }] : []))), () => setCustom(x => x.map(y => (y.key === c.key ? { ...y, quantity: Math.min(30, y.quantity + 1) } : y))), c.name)}<b>{num(c.priceSom * c.quantity)}</b></div>)}
            {q?.ok && q.lines.filter(l => l.packaging).map((l, i) => <div key={`p${i}`} className="dline soft"><span className="what"><b>{l.name}</b><span>özi qöşiladi</span></span><span>{l.quantity} ta</span><b>{num(l.subtotalSom)}</b></div>)}
            {!lines.length && !custom.length && <p className="empty mid">{shopId ? <><b>Hali taom yöq</b>Nomining bir qismini yozing va Enter bosing.</> : <><b>Restoranni tanlang</b>Menyusi şu yerda qidiriladi.</>}</p>}
          </div>
          {shopId && <form className="handmade" onSubmit={e => { e.preventDefault(); addCustom(); }}><b>Menyuda yöq narsa</b><div className="row"><input aria-label="Nomi" placeholder="Nomi" maxLength={80} value={cName} onChange={e => setCName(e.target.value)} /><input aria-label="Narxi, söm" inputMode="numeric" placeholder="Narxi, söm" value={cPrice} onChange={e => { const d = e.target.value.replace(/\D/g, '').slice(0, 7); setCPrice(d ? num(Number(d)) : ''); }} /><button type="submit" className="btn" disabled={!cOk}>Qöşiş</button></div></form>}
        </div>

        <div className="box">
          <h2>3. Yetkaziş va tölov</h2>
          <div className={`spotbox${big ? ' big' : ''}`}>
            {big && <div className="spotbar float"><b>Joyni xaritada bosing yoki belgini suring</b><input aria-label="Manzil matni" placeholder="Möljal, köça, uy" maxLength={300} value={own ? spot?.text ?? '' : ''} disabled={!own} onChange={e => setSpot(x => (x ? { ...x, text: e.target.value } : x))} onKeyDown={e => { if (e.key === 'Enter') setBig(false); }} /><button type="button" className="btn primary" disabled={!own} onClick={() => setBig(false)}>Tayyor</button><button type="button" className="btn" onClick={() => setBig(false)}>Orqaga</button></div>}
            <SpotMap shop={shop} spot={spot} big={big} onBig={() => { if (who) setBig(true); }} onPicked={picked} />
          </div>
          <div className="cards2" role="radiogroup" aria-label="Yetkaziş">{WAYS.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={wayOn === k} disabled={!ways[k].ok} onClick={() => setWay(k)}><b>{t}</b><span>{ways[k].ok && ways[k].som ? som(ways[k].som!) : ways[k].note || '—'}</span></button>)}</div>
          <div className="cards2 pay" role="radiogroup" aria-label="Tölov">{PAYS.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={payOn === k} disabled={!pays[k].ok} title={pays[k].note || undefined} onClick={() => setPay(k)}><b>{t}</b>{!pays[k].ok && pays[k].note && <span>{pays[k].note}</span>}</button>)}</div>
          {payOn && <p className="hintline">{payOn === 'CASH' ? 'Mijozga tasdiqlaş xabari boradi. U rozi bölgaç restoranga ötadi.' : 'Mijozga karta raqami bilan xabar boradi. Pul tuşgaç restoranga ötadi.'}</p>}
          <span className="gap" />
          <div className="sums" data-old={quote?.key !== askKey}>
            {bill && <><div className="fact"><span>Taomlar</span><b>{som(bill.food)}</b></div>{bill.extra > 0 && <div className="fact"><span>Idiş va platforma xizmati</span><b>{som(bill.extra)}</b></div>}
              {wayOn && wayOn !== 'PICKUP' && wayOn !== 'WALK_OK' && <div className="fact"><span>Yetkaziş{q?.roadM ? `, ${road(q.roadM)}` : ''}</span><b>{bill.way === null ? 'taksida aytiladi' : som(bill.way)}</b></div>}
              <div className="fact all"><span>Mijoz tölaydi</span><b>{som(bill.total)}</b></div></>}
          </div>
          {(error ?? problem) && <div className="fail" role="alert">{error ?? problem}</div>}
          <button type="button" className="btn primary big wide" disabled={busy || Boolean(missing) || old} onClick={() => void create()}>{busy ? 'Kuting…' : missing ?? 'Buyurtma yaratiş'}{!busy && !missing && <Kbd>Ctrl Enter</Kbd>}</button>
        </div>
      </div>
    </section>
  );
}
