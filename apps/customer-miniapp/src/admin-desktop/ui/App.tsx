import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { TOWN_CENTER, type LatLng } from '../../lib/mapConfig';
import { ADDRESS, buttonsOf } from '../core/actions';
import { num, som } from '../core/format';
import { moneyTarget, type MoneyTab } from '../core/money';
import type { State, Store } from '../core/store';
import type { Order } from '../core/types';
import { Chats, type ChatRef } from './Chats';
import { Couriers, type CourierTab } from './Couriers';
import { Customers } from './Customers';
import { History } from './History';
import { Icon, type IconName } from './icons';
import { Login } from './Login';
import { LiveMap, type MapScene } from './map';
import { Money } from './Money';
import { NewOrder } from './NewOrder';
import { OrderList, visibleOrders, type ListTab } from './OrderList';
import { OrderPanel, type PanelTab } from './OrderPanel';
import { closeTop, Kbd, Notices, QrCard, useNow, WindowButtons, type Call } from './parts';
import { Promo } from './Promo';
import { Reports } from './Reports';
import { Restaurants } from './Restaurants';
import { Search, type Command } from './Search';
import { Settings, type SettingsTab } from './Settings';

export function App({ store }: { store: Store }): JSX.Element {
  const s = useSyncExternalStore(store.subscribe, store.snapshot);
  if (s.phase === 'starting') return <div className="login" />;
  return s.phase === 'login' ? <Login store={store} /> : <Main store={store} s={s} />;
}

type Page = 'map' | 'chats' | 'history' | 'money' | 'people' | 'couriers' | 'shops' | 'promo' | 'reports' | 'new' | 'settings';
const GPS_OLD_S = 120;
function sceneOf(s: State, sel: Order | null): MapScene {
  const active = s.today?.active ?? [];
  const point = new Map(s.points.filter(p => p.lat !== null && p.lng !== null).map(p => [p.id, { lat: p.lat!, lng: p.lng! }]));
  const on = sel && !active.some(o => o.code === sel.code) ? [...active, sel] : active;
  return {
    shops: s.points.filter(p => point.has(p.id)).map(p => ({ id: p.id, name: p.name, ...point.get(p.id)!, count: active.filter(o => o.restaurantId === p.id).length })),
    orders: on.filter(o => o.delivery.mode !== 'PICKUP' && o.delivery.lat !== null && o.delivery.lng !== null).map(o => ({
      code: o.code, lat: o.delivery.lat!, lng: o.delivery.lng!, from: point.get(o.restaurantId) ?? null, selected: o.code === sel?.code,
      urgent: (s.merged.byOrder.get(o.code) ?? []).some(p => !p.acked),
    })),
    couriers: (s.couriers?.couriers ?? []).filter(c => c.position).map(c => ({
      id: c.id, name: c.activeCount ? `${c.name}, ${c.activeCount} ta` : `${c.name}, böş`, lat: c.position!.lat, lng: c.position!.lng, busy: c.activeCount > 0, stale: c.position!.ageSec > GPS_OLD_S,
    })),
  };
}

function Main({ store, s }: { store: Store; s: State }): JSX.Element {
  const now = useNow();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LiveMap | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [page, setPage] = useState<Page>('map');
  /** A page stays alive after the first visit: a half-written message or order is there again after a look at the map. */
  const [visited, setVisited] = useState<ReadonlySet<Page>>(new Set<Page>());
  useEffect(() => { setVisited(v => (v.has(page) ? v : new Set([...v, page]))); }, [page]);
  /** Where Esc leads back to from an order that was opened from another page. */
  const back = useRef<Page>('map');
  const [toChat, setToChat] = useState<{ ref: ChatRef; n: number } | null>(null);
  const [toPerson, setToPerson] = useState<{ id: string; n: number } | null>(null);
  const [toNew, setToNew] = useState<{ id: string; n: number } | null>(null);
  const [toMoney, setToMoney] = useState<{ tab: MoneyTab; key: string | null; n: number } | null>(null);
  const [toCourier, setToCourier] = useState<{ tab: CourierTab; n: number } | null>(null);
  const [toShop, setToShop] = useState<{ id: string | null; pause?: boolean; n: number } | null>(null);
  const [toSettings, setToSettings] = useState<{ tab: SettingsTab; shop?: string; n: number } | null>(null);
  const jump = useRef(0);
  const [list, setList] = useState<ListTab>('active');
  const [cursor, setCursor] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  /** An old order found by the search: it is not in today's lists, so its picture is kept here. */
  const [far, setFar] = useState<Order | null>(null);
  const [tab, setTab] = useState<PanelTab>('order');
  const [action, setAction] = useState<string | null>(null);
  const [place, setPlace] = useState<LatLng | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [search, setSearch] = useState(false);
  const [sat, setSat] = useState(false);
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);
  const say = useCallback((text: string): void => setSaid(x => ({ text, n: (x?.n ?? 0) + 1 })), []);
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(null), 5000); return () => clearTimeout(t); }, [said]);

  const live = sel ? store.orderByCode(sel) : null;
  /** An order that left today's lists while it was open (midnight) stays readable as it was. */
  const kept = useRef<Order | null>(null);
  if (live) kept.current = live;
  const order = sel ? live ?? (far?.code === sel ? far : kept.current?.code === sel ? kept.current : null) : null;

  const open = useCallback((code: string | null, fly = true): void => {
    setSel(code); setTab('order'); setAction(null); setPlace(null); setCall(null);
    if (!code && back.current !== 'map') { setPage(back.current); back.current = 'map'; }
    if (code) { back.current = 'map'; setPage('map'); setCursor(code); if (fly) setTimeout(() => map.current?.showOrder(code), 0); }
  }, []);
  const openRef = useRef(open);
  openRef.current = open;
  const go = (p: Page): void => { back.current = 'map'; setCall(null); if (p !== 'map' && p !== page) { setSel(null); setAction(null); } setPage(p); };
  /** From a conversation or a customer: the order on the map, and Esc brings back to where it was opened. */
  const visit = (o: Order, chat = false): void => { const from = page; setFar(o); open(o.code); back.current = from; if (chat) setTab('chat'); };
  const chatWith = (ref: ChatRef): void => { setToChat({ ref, n: ++jump.current }); go('chats'); };
  const person = (id: string): void => { setToPerson({ id, n: ++jump.current }); go('people'); };
  const orderFor = (id: string): void => { setToNew({ id, n: ++jump.current }); go('new'); };
  const moneyFor = (problemKey: string): void => { const t = moneyTarget(problemKey); if (t) { setToMoney({ ...t, n: ++jump.current }); go('money'); } };
  const moneyTab = (tab: MoneyTab): void => { setToMoney({ tab, key: null, n: ++jump.current }); go('money'); };
  const courierTab = (tab: CourierTab): void => { setToCourier({ tab, n: ++jump.current }); go('couriers'); };
  const shopPage = (id: string | null, pause = false): void => { setToShop({ id, pause, n: ++jump.current }); go('shops'); };
  const settingsTab = (tab: SettingsTab, shop?: string): void => { setToSettings({ tab, shop, n: ++jump.current }); go('settings'); };
  const seeOnMap = (p: LatLng): void => { open(null); go('map'); setTimeout(() => map.current?.showPoint(p), 0); };
  const moneyRef = useRef(moneyFor);
  moneyRef.current = moneyFor;
  const chatRef = useRef(chatWith);
  chatRef.current = chatWith;

  useEffect(() => {
    const m = new LiveMap({
      order: code => openRef.current(code, false),
      shop: id => { const r = store.state.restaurants.find(x => x.id === id); if (r?.phone) setCall({ name: r.name, phone: r.phone }); },
      ground: () => setCall(null),
      picked: p => setPlace(p),
    });
    map.current = m;
    m.start(box.current!).catch(err => { console.warn('[map]', err); setMapFailed(true); });
    store.onCourier((id, lat, lng) => m.move(id, lat, lng));
    store.onOpen(n => { if (n?.chat) chatRef.current(n.chat); else if (n && moneyTarget(n.key)) moneyRef.current(n.key); else if (n?.orderCode) openRef.current(n.orderCode); });
    return () => { store.onCourier(() => undefined); m.stop(); map.current = null; };
  }, [store]);

  useEffect(() => { map.current?.draw(sceneOf(s, order)); }, [s.today, s.couriers, s.points, s.merged, order, s]);
  useEffect(() => { map.current?.satellite(sat); }, [sat]);
  const picking = action === ADDRESS && order !== null;
  useEffect(() => {
    if (!picking || !order) { map.current?.pick(null); return; }
    map.current?.pick(order.delivery.lat !== null && order.delivery.lng !== null ? { lat: order.delivery.lat, lng: order.delivery.lng } : TOWN_CENTER);
    return () => map.current?.pick(null);
    // The pin is put down once per question; a new picture of the order must not move it back.
  }, [picking, order?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = visibleOrders(s, list);
  const act = (a: string | null): void => { if (a === ADDRESS && page === 'history') { back.current = 'history'; setPage('map'); } setAction(a); setPlace(null); };
  const keys = (e: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]')) { if (e.key === 'Escape') closeTop(); return; } // a question is open: it has the whole keyboard
    if (e.ctrlKey && !e.altKey && e.code === 'KeyK') { e.preventDefault(); setSearch(x => !x); return; }
    if (e.ctrlKey && !e.altKey && e.code === 'KeyN') { e.preventDefault(); setSearch(false); go('new'); return; }
    if (e.key === 'Escape') {
      if (search) setSearch(false); else if (call) setCall(null); else if (sel && action) act(null); else if (closeTop()) return; else if (sel) open(null); else if (page !== 'map') go('map'); else open(null);
      return;
    }
    const typing = e.target instanceof HTMLElement && Boolean(e.target.closest('input, textarea, select'));
    if (typing || search || (page !== 'map' && page !== 'history') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (page === 'map' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      if (!rows.length || action) return;
      e.preventDefault();
      const i = rows.findIndex(o => o.code === (cursor ?? sel));
      const next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
      setCursor(next.code);
      const el = document.querySelector<HTMLElement>(`.order[data-code="${next.code}"]`);
      el?.focus(); el?.scrollIntoView({ block: 'nearest' });
      if (sel) open(next.code);
    } else if (/^[1-9]$/.test(e.key) && order && !action && tab !== 'chat') {
      const p = (s.merged.byOrder.get(order.code) ?? []).find(x => !x.acked);
      const a = buttonsOf(order, p?.kind ?? null)[Number(e.key) - 1];
      if (a) { e.preventDefault(); act(a); }
    }
  };
  const keysRef = useRef(keys);
  keysRef.current = keys;
  useEffect(() => { const f = (e: KeyboardEvent): void => keysRef.current(e); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);

  const commands: Command[] = [
    { name: 'Yangi buyurtma', words: 'yangi buyurtma yaratiş qöşiş', icon: 'plus', run: () => go('new') },
    { name: 'Çatlar', words: 'çat chat murojaat xabar', icon: 'chat', run: () => go('chats') },
    { name: 'Buyurtmalar tarixi', words: 'tarix eski buyurtmalar excel', icon: 'list', run: () => go('history') },
    { name: 'Pul: navbat', words: 'pul ötkazma tölov hisob navbat', icon: 'card', run: () => moneyTab('queue') },
    { name: 'Pul: ötkazmalar tarixi', words: 'pul ötkazmalar tarixi', icon: 'card', run: () => moneyTab('history') },
    { name: 'Pul: qaytarişlar', words: 'pul qaytariş qaytarişlar vozvrat', icon: 'undo', run: () => moneyTab('refunds') },
    { name: 'Pul: komissiya', words: 'pul komissiya qarz', icon: 'card', run: () => moneyTab('commission') },
    { name: 'Pul: kartalar', words: 'pul karta kartalar', icon: 'card', run: () => moneyTab('cards') },
    { name: 'Pul: kuryerlar puli', words: 'pul kuryer kuryerlar puli hisobi', icon: 'card', run: () => moneyTab('couriers') },
    { name: 'Kuryerlar', words: 'kuryer kuryerlar röyxati parol ogohlantiriş blok', icon: 'car', run: () => courierTab('list') },
    { name: 'Kuryerlar: yetkazişlar', words: 'kuryer yetkaziş yetkazişlar biriktiriş', icon: 'car', run: () => courierTab('ways') },
    { name: 'Kuryerlar: narxlar va oşiriş', words: 'kuryer narx narxlar tarif km oşiriş yuklama', icon: 'bolt', run: () => courierTab('prices') },
    { name: 'Kuryerlar: statistika', words: 'kuryer statistika tezlik', icon: 'chart', run: () => courierTab('stats') },
    { name: 'Taksi kompaniyalari', words: 'taksi kompaniya muammo operator', icon: 'car', run: () => courierTab('taxi') },
    { name: 'Restoranlar', words: 'restoran restoranlar dökon parol telefon', icon: 'shop', run: () => shopPage(null) },
    { name: 'Restoranlarni vaqtinça yopiş', words: 'restoran yopiş vaqtinça pauza bayram dam oliş', icon: 'calendar', run: () => shopPage(null, true) },
    { name: 'Aksiya va slaydlar', words: 'aksiya slayd banner rasm reklama 1+1', icon: 'tag', run: () => go('promo') },
    { name: 'Zonalar va joylar', words: 'zona zonalar joy joylar möljal nuqta markaz çegara', icon: 'pin', run: () => settingsTab('zones') },
    { name: 'Tölov va platforma haqi', words: 'sozlama tölov naqd platforma haqi komissiya', icon: 'card', run: () => settingsTab('money') },
    { name: 'Jim soatlar', words: 'sozlama jim soat bildirişnoma tun', icon: 'bell', run: () => settingsTab('notice') },
    { name: 'Hisobot', words: 'hisobot aylanma tuşum statistika', icon: 'chart', run: () => go('reports') },
    { name: 'Mijozlar', words: 'mijoz mijozlar bloklaş naqd', icon: 'user', run: () => go('people') },
    { name: 'Hammasini xaritada körsatiş', words: 'xarita hammasi', icon: 'map', run: () => { open(null); go('map'); map.current?.fitAll(); } },
    { name: sat ? 'Sxema körinişi' : 'Sputnik körinişi', words: 'sputnik sxema xarita', icon: 'layers', run: () => setSat(!sat) },
    { name: 'Sozlamalar', words: 'sozlama sozlamalar çiqiş versiya', icon: 'gear', run: () => settingsTab('pc') },
  ];
  const t = s.today;
  const onDuty = (s.couriers?.couriers ?? []).filter(c => c.state === 'ONLINE' || c.state === 'DELIVERING').length;
  const waiting = (s.attention?.waitingTickets ?? 0) + (s.attention?.waitingRestaurantChats ?? 0);
  const moneyWaits = s.attention?.items.filter(i => !i.acked && moneyTarget(i.key)).length ?? 0;
  const urgent = s.attention?.items.filter(i => i.alarm).length ?? 0;
  return (
    <div className="app">
      <nav aria-label="Bölimlar">
        <span className="logo">DS</span>
        {([['map', 'map', 'Xarita', urgent], ['chats', 'chat', 'Çat', waiting], ['history', 'list', 'Tarix', 0], ['money', 'card', 'Pul', moneyWaits], ['people', 'user', 'Mijoz', 0], ['couriers', 'car', 'Kuryer', 0], ['shops', 'shop', 'Restoran', 0], ['promo', 'tag', 'Aksiya', 0], ['reports', 'chart', 'Hisobot', 0]] as Array<[Page, IconName, string, number]>).map(([p, icon, name, n]) => <button key={p} type="button" aria-current={page === p} onClick={() => go(p)}><Icon n={icon} s={22} />{name}{n > 0 && <i>{n}</i>}</button>)}
        <span className="gap" />
        <button type="button" aria-current={page === 'settings'} onClick={() => go('settings')}><Icon n="gear" s={22} />Sozlama</button>
      </nav>
      <header className="top">
        <button type="button" className="find" onClick={() => setSearch(true)}><Icon n="search" s={17} /><span>Kod, telefon, ism yoki restoran</span><Kbd>Ctrl K</Kbd></button>
        {t && <span className="sum" title={`Yetkazildi: ${t.orders.delivered}, bekor: ${t.orders.cancelled}, naqd: ${som(t.cashSom)}`}>Bugun <b>{num(t.orders.total)} ta</b>, tuşum <b>{som(t.revenueSom)}</b></span>}
        {s.couriers && <span className={`chip ${onDuty ? 'ok' : ''}`}>{onDuty ? `${onDuty} kuryer liniyada` : 'Liniyada kuryer yöq'}</span>}
        <span className="gap" />
        <button type="button" className="btn primary make" aria-current={page === 'new'} onClick={() => go('new')}><Icon n="plus" s={18} />Yangi buyurtma<Kbd>Ctrl N</Kbd></button>
        <WindowButtons host={store.host} />
      </header>
      <main>
        <div className="map" ref={box} data-panel={order !== null} />
        {mapFailed && <p className="mapfail">Xarita oçilmadi. Röyxat va buyurtmalar işlayveradi. Ilovani yopib qayta oçing.</p>}
        {s.offline && <div className="offline" role="alert"><Icon n="warn" s={18} />Aloqa yöq. Ekrandagi malumot eskirgan bölişi mumkin.</div>}
        <OrderList store={store} s={s} tab={list} sel={sel ?? cursor} now={now} say={say} onTab={x => { setList(x); setCursor(null); }} onPick={open} onChat={id => chatWith({ kind: 'TICKET', id })} onMoney={moneyFor} />
        <div className="maptools">
          <button type="button" className="btn" onClick={() => setSat(!sat)}><Icon n="layers" s={18} />{sat ? 'Sxema' : 'Sputnik'}</button>
          <button type="button" className="btn" onClick={() => { open(null); map.current?.fitAll(); }}><Icon n="map" s={18} />Hammasi körinsin</button>
        </div>
        {(visited.has('chats') || page === 'chats') && <Chats store={store} s={s} on={page === 'chats'} target={toChat} say={say} onCall={setCall} onOrder={visit} onCustomer={person} onNewOrder={orderFor} />}
        {(visited.has('history') || page === 'history') && <History store={store} s={s} on={page === 'history'} sel={page === 'history' ? sel : null} say={say} onFresh={setFar} onOpen={o => { setFar(o); setSel(o.code); setTab('order'); setAction(null); setCall(null); }} />}
        {(visited.has('money') || page === 'money') && <Money store={store} s={s} on={page === 'money'} target={toMoney} say={say} onCall={setCall} onOrder={visit} onTicket={id => chatWith({ kind: 'TICKET', id })} />}
        {(visited.has('couriers') || page === 'couriers') && <Couriers store={store} s={s} on={page === 'couriers'} target={toCourier} say={say} onCall={setCall} onOrder={visit} onMap={seeOnMap} onMoney={() => moneyTab('couriers')} onZones={() => settingsTab('zones')} onSettings={() => settingsTab('courier')} />}
        {(visited.has('shops') || page === 'shops') && <Restaurants store={store} s={s} on={page === 'shops'} target={toShop} say={say} onCall={setCall} onChat={chatWith} onPoint={id => settingsTab('zones', id)} />}
        {(visited.has('promo') || page === 'promo') && <Promo k={{ store, on: page === 'promo', say }} />}
        {(visited.has('reports') || page === 'reports') && <Reports store={store} s={s} on={page === 'reports'} say={say} />}
        {(visited.has('people') || page === 'people') && <Customers store={store} s={s} on={page === 'people'} target={toPerson} say={say} onCall={setCall} onOrder={visit} onNewOrder={orderFor} />}
        {(visited.has('new') || page === 'new') && <NewOrder store={store} s={s} on={page === 'new'} target={toNew} say={say} onClose={() => go('map')} onMade={code => open(code)} />}
        {order && (page === 'map' || page === 'history') && <OrderPanel store={store} s={s} o={order} now={now} tab={tab} action={action} place={place} onTab={x => { setTab(x); act(null); }} onAction={act} onClose={() => open(null)} onCall={setCall} say={say} />}
        {call && <QrCard call={call} host={store.host} onClose={() => setCall(null)} />}
        {(visited.has('settings') || page === 'settings') && <Settings store={store} s={s} on={page === 'settings'} target={toSettings} say={say} onPrices={() => courierTab('prices')} />}
        <Notices list={s.active ? s.notices.filter(n => !n.red) : []} onOpen={k => store.openNotice(k)} onLater={k => void store.laterNotice(k)} onClose={k => store.closeNotice(k)} />
        {said && <div className="said" role="status" key={said.n}>{said.text}</div>}
      </main>
      {search && <Search store={store} s={s} commands={commands} onClose={() => setSearch(false)} onOrder={o => { setFar(o); open(o.code); }}
        onRestaurant={r => shopPage(r.id)}
        onCustomer={c => person(c.id)} />}
    </div>
  );
}
