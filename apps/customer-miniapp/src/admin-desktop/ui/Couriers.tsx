import { useEffect, useState } from 'react';
import {
  blockText, canAssign, canLose, clean, courierState, CASH_LIMIT_MAX, DELIVERY, deliveryOpen, deliveryWarnings, dutyOffText, HAND_STRIKES, lostDebt, strikeText, transportText, TRANSPORTS, typedPhone, typedSom, vehicleText, within,
  type CourierFull, type CourierSettings, type CourierStats, type Delivery, type Strikes, type Surge,
} from '../core/control';
import { clock, dayOf, num, phoneText, road, som, stamp } from '../core/format';
import type { State } from '../core/store';
import type { BoardCourier, Order } from '../core/types';
import { Chips, Dialog, Dot, Field, Head, MAYBE_MADE, Old, Photo, PictureButton, SecretDialog, Switch, useAsk, useSend, type Kit, type Secret } from './ctlParts';
import { Icon } from './icons';
import { Empty, Tile } from './moneyParts';
import { IconButton, Pick, useKeys, usePoll, type Call } from './parts';
import { Prices } from './Prices';
import { Taxi } from './Taxi';

export type CourierTab = 'list' | 'ways' | 'prices' | 'stats' | 'taxi';
export interface CouriersProps extends Kit {
  s: State; target: { tab: CourierTab; n: number } | null; onCall: (c: Call) => void; onOrder: (o: Order, chat: boolean) => void;
  onMap: (p: { lat: number; lng: number }) => void; onMoney: () => void; onZones: () => void; onSettings: () => void;
}
const TABS: ReadonlyArray<readonly [CourierTab, string]> = [['list', 'Kuryerlar'], ['ways', 'Yetkazişlar'], ['prices', 'Narxlar'], ['stats', 'Statistika'], ['taxi', 'Taksi kompaniyalari']];
const EVERY = 30_000;
const account = (b: BoardCourier | null): number => (b?.money ? b.money.cardEarningDueSom - b.money.cashFoodHeldSom - b.money.dsShareDebtSom : 0);
const secretOf = (r: { name: string; phone: string; password: string }): Secret => ({
  title: `${r.name}: DS Kuryer ilovasiga kiriş`, rows: [['Login, telefon raqami', r.phone], ['Parol', r.password]], copy: `DS Kuryer\nLogin: ${r.phone}\nParol: ${r.password}`,
  note: 'Parol faqat hozir körinadi, tizim uni saqlamaydi. Kuryerga özingiz ayting yoki şaxsiy xabarda yuboring.',
});

/** Arrow keys walk a table; the chosen row stays in sight. */
export function useRows(on: boolean, ids: string[], sel: string | null, pick: (id: string) => void): void {
  useKeys(on, (e, typing) => {
    if (typing || !ids.length || e.ctrlKey || e.altKey || e.metaKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const i = ids.indexOf(sel ?? '');
    const id = ids[i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
    pick(id);
    document.querySelector(`.page:not([hidden]) [data-row="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  });
}

export function Couriers(p: CouriersProps): JSX.Element {
  const [tab, setTab] = useState<CourierTab>('list');
  useEffect(() => { if (p.target) setTab(p.target.tab); }, [p.target]);
  const bar = (right?: JSX.Element): JSX.Element => <header className="bar"><h1>Kuryerlar</h1><div className="tabs2" role="tablist" aria-label="Kuryer bölimlari">{TABS.map(([v, t]) => <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>{t}</button>)}</div><span className="gap" />{right}</header>;
  return (
    <section className="page table couriers" hidden={!p.on} aria-label="Kuryerlar">
      {tab === 'list' ? <List p={p} bar={bar} onPrices={() => setTab('prices')} /> : tab === 'ways' ? <Ways p={p} bar={bar} /> : tab === 'prices' ? <Prices k={p} bar={bar} onZones={p.onZones} /> : tab === 'stats' ? <Stats p={p} bar={bar} /> : <Taxi p={p} bar={bar} />}
    </section>
  );
}
type Bar = (right?: JSX.Element) => JSX.Element;

// ---------------------------------------------------------------- the people
function List({ p, bar, onPrices }: { p: CouriersProps; bar: Bar; onPrices: () => void }): JSX.Element {
  const q = usePoll<{ couriers: CourierFull[] }>(x => p.store.api.get(x), '/couriers', EVERY, p.on);
  const set = usePoll<{ settings: CourierSettings }>(x => p.store.api.get(x), '/courier-settings', EVERY, p.on), surge = usePoll<{ surge: Surge | null }>(x => p.store.api.get(x), '/delivery-surge', EVERY, p.on);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<Secret | null>(null);
  const a = useAsk(p, set.reload);
  const live = new Map((p.s.couriers?.couriers ?? []).map(c => [c.id, c]));
  const rank = (c: CourierFull): number => (!c.isActive ? 4 : blockText(c.blockedUntil) ? 3 : live.get(c.id)?.activeCount ? 0 : live.get(c.id)?.state === 'ONLINE' ? 1 : 2);
  const rows = [...(q.data?.couriers ?? [])].sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name));
  const now = rows.find(c => c.id === sel) ?? rows[0] ?? null;
  useRows(p.on, rows.map(c => c.id), now?.id ?? null, setSel);
  const st = set.data?.settings, up = surge.data?.surge ?? null;
  const flip = (key: 'modeEnabled' | 'taxiBackup', on: boolean): void => a.ask(key === 'modeEnabled'
    ? { title: on ? 'Kuryer rejimini yoqasizmi?' : 'Kuryer rejimini öçirasizmi?', text: on ? 'Yangi buyurtmalar avval DS kuryeriga taklif qilinadi.' : 'Yangi buyurtmalar taksi orqali yetkaziladi. Yölda turgan kuryerlar işini tugatadi.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', danger: !on, done: on ? 'Kuryer rejimi yoqildi' : 'Kuryer rejimi öçirildi', call: ['PUT', '/courier-settings', { modeEnabled: on }] }
    : { title: on ? 'Taksi zaxirani yoqasizmi?' : 'Taksi zaxirani öçirasizmi?', text: on ? 'Kuryer topilmasa, buyurtma taksi kompaniyasiga ötadi. Taksi haqini DS tölaydi.' : 'Kuryer topilmasa, buyurtma taksiga ötmaydi: özingiz hal qilasiz.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', done: on ? 'Taksi zaxira yoqildi' : 'Taksi zaxira öçirildi', call: ['PUT', '/courier-settings', { taxiBackup: on }] });
  return <>
    {bar(<><Old error={q.data ? q.error : null} /><button type="button" className="btn small" onClick={() => setAdding(true)}><Icon n="plus" s={18} />Kuryer qöşiş</button></>)}
    <div className="tiles">
      <div className="tile sw"><span className="what"><b>Kuryer rejimi</b><span>{!st ? set.error ?? 'Yuklanmoqda…' : st.modeEnabled ? 'Buyurtma avval DS kuryeriga boradi' : 'Öçiq: hammasi taksi orqali'}</span></span>{st && <Switch label="Kuryer rejimi" on={st.modeEnabled} onFlip={on => flip('modeEnabled', on)} />}</div>
      <div className="tile sw"><span className="what"><b>Taksi zaxira</b><span>{!st ? '' : st.taxiBackup ? 'Kuryer topilmasa, taksiga ötadi' : 'Kuryer topilmasa, özingiz hal qilasiz'}</span></span>{st && <Switch label="Taksi zaxira" on={st.taxiBackup} onFlip={on => flip('taxiBackup', on)} />}</div>
      <div className="tile sw" data-hot={up !== null}><span className="what"><b>{up ? `Narx +${up.percent}% baland` : 'Ortiqça yuklama'}</b><span>{surge.data ? up ? (up.until ? `${stamp(up.until)} gaça` : 'özingiz öçirguningizça') : 'Hozir narx odatdagidek' : surge.error ?? ''}</span></span><button type="button" className="btn small" onClick={onPrices}><Icon n="bolt" s={17} />{up ? 'Özgartiriş' : 'Narxni oşiriş'}</button></div>
    </div>
    <div className="split">
      <div className="grid people2" role="table" aria-label="Kuryerlar">
        <div className="tr head" role="row">{['Kuryer', 'Holati', 'Bugun topgani', 'Naqd qölida', 'Hisobi, söm'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{rows.map(c => { const b = live.get(c.id) ?? null, x = courierState(c, b), m = account(b); return (
          <div key={c.id} className="tr" role="row" data-row={c.id} aria-selected={c === now} onClick={() => setSel(c.id)}>
            <span role="cell" className="who"><Photo k={p} url={c.driverPhotoUrl} name={c.name} s={30} /><b>{c.name}</b>{c.activeStrikes > 0 && <span className="chip warnc" title={`Oxirgi 30 kunda ${c.activeStrikes} ta ogohlantiriş`}><Icon n="warn" s={14} />{c.activeStrikes}</span>}</span>
            <span role="cell" title={x.text}><Dot tone={x.dot}>{x.text}</Dot></span><span role="cell">{num(b?.money?.earnedTodaySom ?? 0)}</span><span role="cell">{num(b?.money?.cashFoodHeldSom ?? 0)}</span><b role="cell" className={m < 0 ? 'bad' : ''}>{num(m)}</b></div>); })}
          {!rows.length && <Empty error={q.error} wait={!q.data} title="Hali kuryer yöq" text="«Kuryer qöşiş»ni bosing: DS Kuryer ilovasiga kiriş uçun parol beriladi." />}</div>
      </div>
      {now ? <Person key={now.id} p={p} c={now} b={live.get(now.id) ?? null} reload={q.reload} onSecret={setSecret} /> : <aside className="card"><div className="empty mid"><b>Kuryer tanlanmagan</b></div></aside>}
    </div>
    <footer className="keys"><kbd>↑↓</kbd> keyingi kuryer<span className="gap" />Hisobi minusda bölsa, kuryer DS ga pul berişi kerak</footer>
    {adding && <CourierForm p={p} c={null} reload={q.reload} onClose={() => setAdding(false)} onSecret={setSecret} />}
    {secret && <SecretDialog k={p} s={secret} onDone={() => setSecret(null)} />}
    {a.node}
  </>;
}

function Person({ p, c, b, reload, onSecret }: { p: CouriersProps; c: CourierFull; b: BoardCourier | null; reload: () => Promise<void>; onSecret: (s: Secret) => void }): JSX.Element {
  const [edit, setEdit] = useState(false);
  const [warn, setWarn] = useState(false);
  const [pass, setPass] = useState(false);
  const act = useSend(p.store, reload);
  const a = useAsk(p, reload);
  const car = vehicleText(c), block = blockText(c.blockedUntil), duty = dutyOffText(c.dutyOffReason), m = account(b);
  const open = async (code: string): Promise<void> => { const o = await p.store.findOrder(code); if (o) p.onOrder(o, false); else p.say(`${code}: buyurtma oçilmadi`); };
  return (
    <aside className="card" aria-label={`Kuryer: ${c.name}`}>
      <Head><Photo k={p} url={c.driverPhotoUrl} name={c.name} s={48} /><span className="what sel"><b>{c.name}</b><span>{phoneText(c.phone)}</span></span>
        <IconButton n="phone" label="Qönğiroq uçun QR kod" className="btn" onClick={() => p.onCall({ name: c.name, phone: c.phone })} /><IconButton n="pen" label="Tahrirlaş" className="btn" onClick={() => setEdit(true)} /></Head>
      <div className="scroll">
        {block && <div className="note red"><b>{block}</b><button type="button" className="link" onClick={() => setWarn(true)}>Blokni oçiş</button></div>}
        {!block && duty && <div className="note"><b>{duty}</b>Kuryer ilovasida «Işdaman»ni özi qayta yoqadi.</div>}
        {c.mockSeenAt && <div className="note red"><b>Soxta GPS sezildi</b>{stamp(c.mockSeenAt)} da telefonidan soxta joylaşuv keldi.</div>}
        {b && b.active.length > 0 && <div><h3>Hozir yöldagi buyurtmalari</h3>{b.active.map(x => <button key={x.deliveryId} type="button" className="fact press" onClick={() => void open(x.orderCode)}><span>{x.orderCode}, {x.restaurantName}</span><b>{x.status === 'PICKED_UP' ? 'yölda' : 'olişga ketdi'}</b></button>)}</div>}
        {b?.money && <div className="acct">
          <div className="fact"><span>Kartadan topgani</span><b>{som(b.money.cardEarningDueSom)}</b></div><div className="fact"><span>Naqd qölida</span><b>{som(b.money.cashFoodHeldSom)}</b></div><div className="fact"><span>DS uluşi qarzi</span><b>{som(b.money.dsShareDebtSom)}</b></div>
          <div className="fact total"><span>{m < 0 ? 'DS ga beradi' : 'Siz berasiz'}</span><b className={m < 0 ? 'bad' : ''}>{som(Math.abs(m))}</b></div></div>}
        <div><div className="fact"><span>Transport</span><b>{transportText(c.transport)}{car && `: ${car}`}</b></div>
          <div className="fact"><span>Naqd çegarasi</span><b>{som(c.effectiveCashLimitSom)}{c.cashLimitSom === null && ', umumiy'}</b></div>
          <div className="fact"><span>Oxirgi marta ilovada</span><b>{c.lastSeenAt ? stamp(c.lastSeenAt) : 'hali kirmagan'}</b></div>
          <div className="fact"><span>Işga olingan</span><b>{dayOf(c.createdAt)}</b></div></div>
        {c.transport !== 'FOOT' && c.vehiclePhotoUrl && <Photo k={p} url={c.vehiclePhotoUrl} name={car} s={96} />}
      </div>
      <div className="row"><button type="button" className="btn primary grow" onClick={p.onMoney}><Icon n="card" s={17} />Pul hisobi</button><button type="button" className="btn grow" disabled={!b?.position} onClick={() => p.onMap(b!.position!)}><Icon n="map" s={17} />Xaritada</button></div>
      <div className="two2 trio">
        <button type="button" className="btn" onClick={() => setWarn(true)}>Ogohlantiriş</button>
        <button type="button" className="btn" onClick={() => { act.clear(); setPass(true); }}>Yangi parol</button>
        <button type="button" className={`btn ${c.isActive ? 'reddish' : ''}`} onClick={() => a.ask(c.isActive
          ? { title: `${c.name} işdan öçirilsinmi?`, text: 'Kuryer ilovadan darhol çiqadi va yangi buyurtma olmaydi. Keyin qayta yoqsa böladi.', go: 'Ha, öçiraman', danger: true, done: `${c.name} öçirildi`, call: ['PATCH', `/couriers/${c.id}`, { isActive: false }] }
          : { title: `${c.name} qayta yoqilsinmi?`, text: 'Kuryer eski paroli bilan yana kira oladi.', go: 'Ha, yoqaman', done: `${c.name} yoqildi`, call: ['PATCH', `/couriers/${c.id}`, { isActive: true }] })}>{c.isActive ? 'Öçiriş' : 'Yoqiş'}</button>
      </div>
      {edit && <CourierForm p={p} c={c} reload={reload} onClose={() => setEdit(false)} onSecret={onSecret} />}
      {warn && <StrikesDialog p={p} c={c} reload={reload} onClose={() => setWarn(false)} />}
      {pass && <Dialog title={`${c.name}: yangi parol berilsinmi?`} text="Eski parol işlamaydi, kuryer hamma telefondan çiqadi. Yangi parol keyingi oynada bir marta körinadi." go="Ha, yangi parol" busy={act.busy} error={act.error} onClose={() => setPass(false)}
        onGo={() => void act.send<{ name: string; phone: string; password: string }>('POST', `/couriers/${c.id}/password`, {}, r => { setPass(false); onSecret(secretOf(r)); })} />}
      {a.node}
    </aside>
  );
}

const MODEL: Record<string, string> = { CAR: 'Masalan: Chevrolet Cobalt', MOTO: 'Masalan: Honda Dio', BIKE: 'Masalan: Stels' };
function CourierForm({ p, c, reload, onClose, onSecret }: { p: CouriersProps; c: CourierFull | null; reload: () => Promise<void>; onClose: () => void; onSecret: (s: Secret) => void }): JSX.Element {
  const [name, setName] = useState(c?.name ?? '');
  const [phone, setPhone] = useState('');
  const [way, setWay] = useState<string | null>(c?.transport ?? null);
  const [model, setModel] = useState(c?.vehicleModel ?? '');
  const [color, setColor] = useState(c?.vehicleColor ?? '');
  const [plate, setPlate] = useState(c?.vehiclePlate ?? '');
  const [cash, setCash] = useState(c?.cashLimitSom == null ? '' : num(c.cashLimitSom));
  const act = useSend(p.store, reload);
  const limit = typedSom(cash), badLimit = limit !== null && !within(limit, [0, CASH_LIMIT_MAX]);
  const wheels = way !== null && way !== 'FOOT', number = typedPhone(phone), n = clean(name);
  const ready = n.length >= 2 && way !== null && !badLimit && (c !== null || number !== null);
  const field = (v: string): string | null => (wheels ? clean(v) || null : null);
  const all = { name: n, transport: way, cashLimitSom: limit, vehicleModel: field(model), vehicleColor: field(color), vehiclePlate: field(plate)?.toUpperCase() ?? null };
  const go = (): void => {
    if (!c) { void act.send<{ name: string; phone: string; password: string }>('POST', '/couriers', { ...all, phone: number }, r => { onClose(); onSecret(secretOf(r)); }, { NO_ANSWER: MAYBE_MADE }); return; }
    const body = Object.fromEntries(Object.entries(all).filter(([key, v]) => v !== (c[key as keyof CourierFull] ?? null)));
    if (!Object.keys(body).length) { onClose(); return; }
    void act.send('PATCH', `/couriers/${c.id}`, body, () => { p.say(`${n}: saqlandi`); onClose(); });
  };
  return (
    <Dialog title={c ? `${c.name}: tahrirlaş` : 'Kuryer qöşiş'} text={c ? `Login, telefon raqami: ${phoneText(c.phone)}` : 'Parol keyingi oynada bir marta körinadi. Rasmlarini keyin yuklaysiz.'} go={c ? 'Saqlaş' : 'Qöşiş'} disabled={!ready} busy={act.busy} error={act.error} onGo={go} onClose={onClose}>
      {c && <div className="row pics"><Photo k={p} url={c.driverPhotoUrl} name={c.name} s={44} /><PictureButton k={p} path={`/couriers/${c.id}/photo/driver`} text="Özining rasmi" done={`${c.name}: rasm saqlandi`} onDone={reload} />
        {c.transport !== 'FOOT' && <><Photo k={p} url={c.vehiclePhotoUrl} name={c.name} s={44} icon="car" /><PictureButton k={p} path={`/couriers/${c.id}/photo/vehicle`} text="Transport rasmi" done={`${c.name}: transport rasmi saqlandi`} onDone={reload} /></>}</div>}
      <Field label="Ism familiya" value={name} onChange={setName} max={80} />
      {!c && <Field label="Telefon, login ham şu böladi" type="tel" value={phone} onChange={setPhone} max={20} placeholder="+998 90 123 45 67" error={phone.replace(/\D/g, '').length > 9 && !number ? '+998 va 9 raqam yozing' : null} />}
      <span className="lab">Transport</span><Chips label="Transport" list={TRANSPORTS} value={way} onPick={setWay} />
      {wheels && <div className="pairf"><Field label="Modeli" value={model} onChange={setModel} max={60} placeholder={MODEL[way!]} /><Field label="Rangi" value={color} onChange={setColor} max={40} placeholder="Masalan: oq" /></div>}
      {wheels && way !== 'BIKE' && <Field label="Davlat raqami" value={plate} onChange={setPlate} max={20} placeholder="30 A 777 AA" />}
      <Field label="Naqd çegarasi" value={cash} onChange={setCash} max={12} unit="söm" error={badLimit ? '0 dan 10 000 000 gaça' : null} hint="Qölida şunça naqd yiğilsa, yangi naqd buyurtma olmaydi. Böş qolsa, umumiy çegara." />
    </Dialog>
  );
}

function StrikesDialog({ p, c, reload, onClose }: { p: CouriersProps; c: CourierFull; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const q = usePoll<Strikes>(x => p.store.api.get(x), `/couriers/${c.id}/strikes`, 0, true);
  const [kind, setKind] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [off, setOff] = useState<string | null>(null);
  const act = useSend(p.store, async () => { await Promise.all([q.reload(), reload()]); });
  const d = q.data, next = (d?.activeStrikes ?? 0) + 1;
  const go = (): void => void act.send<{ created: boolean; activeStrikes: number }>('POST', `/couriers/${c.id}/strikes`, { kind, note: note.trim() || null }, r => { setKind(null); setNote(''); p.say(r.created ? `${c.name}: ogohlantiriş yozildi, jami ${r.activeStrikes} ta` : 'Bu ogohlantiriş allaqaçon bor'); });
  return (
    <Dialog wide title={`${c.name}: ogohlantirişlar`} text="Oxirgi 30 kun hisoblanadi: 1 ta ogohlantiriş, 2 ta 24 soat blok, 3 ta özingiz oçguningizça blok." back="Yopiş" go={kind ? (next >= 3 ? 'Yozaman, bloklanadi' : next === 2 ? 'Yozaman, 24 soat blok' : 'Ogohlantiriş yoziş') : undefined} danger={next >= 2} busy={act.busy} error={act.error ?? (d ? null : q.error)} onGo={go} onClose={onClose}>
      {d?.blocked && <div className="note red withbtn"><b>{blockText(d.blockedUntil) ?? 'Bloklangan'}</b><button type="button" className="btn small" disabled={act.busy} onClick={() => void act.send('POST', `/couriers/${c.id}/unblock`, {}, () => p.say(`${c.name}: blok oçildi`))}>Blokni oçiş</button></div>}
      <div className="strikes">{d?.strikes.map(x => <div key={x.id} className="move"><span className="what"><b>{strikeText(x.kind)}</b><span>{[stamp(x.createdAt), x.orderCode, x.note].filter(Boolean).join(', ')}</span></span>
        {x.revokedAt ? <span className="chip">Bekor qilingan</span> : !x.active ? <span className="chip">30 kundan eski</span> : off === x.id ? <button type="button" className="btn small danger" disabled={act.busy} onClick={() => void act.send('POST', `/courier-strikes/${x.id}/revoke`, {}, () => { setOff(null); p.say('Ogohlantiriş bekor qilindi'); })}>Ha, bekor qilaman</button> : <button type="button" className="btn small" onClick={() => setOff(x.id)}>Bekor qiliş</button>}</div>)}
        {d && !d.strikes.length && <p className="empty">Ogohlantiriş yöq.</p>}{!d && !q.error && <p className="empty">Yuklanmoqda…</p>}</div>
      <span className="lab">Yangi ogohlantiriş</span><Chips label="Sababi" list={HAND_STRIKES} value={kind} onPick={setKind} />
      <textarea aria-label="Izoh" rows={2} maxLength={300} placeholder="Nima bölgani, qaysi buyurtma" value={note} onChange={e => setNote(e.target.value)} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- deliveries
type WayFilter = 'ALL' | 'OPEN' | 'DONE' | 'BAD';
function Ways({ p, bar }: { p: CouriersProps; bar: Bar }): JSX.Element {
  const q = usePoll<{ deliveries: Delivery[] }>(x => p.store.api.get(x), '/courier-deliveries', 10_000, p.on);
  const [who, setWho] = useState('ALL');
  const [filter, setFilter] = useState<WayFilter>('ALL');
  const [sel, setSel] = useState<string | null>(null);
  const all = q.data?.deliveries ?? [];
  const names = [...new Map(all.flatMap(d => (d.courier ? [[d.courier.id, d.courier.name] as const] : []))).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = all.filter(d => (who === 'ALL' || d.courier?.id === who) && (filter === 'ALL' || (filter === 'OPEN' ? deliveryOpen(d) : filter === 'DONE' ? d.status === 'DELIVERED' : deliveryWarnings(d).length > 0 || ['LOST', 'NO_SHOW'].includes(d.status))));
  const now = rows.find(d => d.id === sel) ?? rows[0] ?? null;
  useRows(p.on, rows.map(d => d.id), now?.id ?? null, setSel);
  const done = rows.filter(d => d.status === 'DELIVERED');
  return <>
    {bar(<Old error={q.data ? q.error : null} />)}
    <div className="bar"><Pick label="Holat" value={filter} list={[['ALL', 'hammasi'], ['OPEN', 'jarayonda'], ['DONE', 'yetkazilgan'], ['BAD', 'muammoli']]} onPick={v => setFilter(v as WayFilter)} /><Pick label="Kuryer" value={who} list={[['ALL', 'hammasi'], ...names]} onPick={setWho} /><span className="gap" />
      {done.length > 0 && <span className="hintline">{done.length} ta yetkazildi, haqi jami {som(done.reduce((n, d) => n + d.deliveryFeeSom, 0))}</span>}</div>
    <div className="split">
      <div className="grid ways" role="table" aria-label="Yetkazişlar">
        <div className="tr head" role="row">{['Vaqt', 'Kod', 'Kuryer', 'Restoran', 'Qayerga', 'Holat', 'Haqi, söm'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{rows.map(d => { const [text, chip] = DELIVERY[d.status] ?? [d.status, '']; const w = deliveryWarnings(d); return (
          <div key={d.id} className="tr" role="row" data-row={d.id} aria-selected={d === now} onClick={() => setSel(d.id)}><span role="cell">{stamp(d.searchStartedAt)}</span><b role="cell">{d.orderCode}</b><span role="cell">{d.courier?.name ?? 'yöq'}</span><span role="cell">{d.restaurant.name}</span><span role="cell" title={d.delivery.addressText}>{d.delivery.addressText}</span>
            <span role="cell"><span className={`chip ${w.some(x => x.bad) ? 'bad' : w.length ? 'warnc' : chip}`}>{(w.find(x => x.bad) ?? w[0])?.text ?? text}</span></span><span role="cell">{num(d.deliveryFeeSom)}</span></div>); })}
          {!rows.length && <Empty error={q.error} wait={!q.data} title="Yetkaziş yöq" text={all.length ? 'Boşqa filtrni tanlang.' : 'Kuryerga ketgan buyurtmalar şu yerda turadi.'} />}</div>
      </div>
      {now ? <Way key={now.id} p={p} d={now} reload={q.reload} /> : <aside className="card"><div className="empty mid"><b>Yetkaziş tanlanmagan</b></div></aside>}
    </div>
    <footer className="keys"><kbd>↑↓</kbd> keyingi yetkaziş<span className="gap" />Jarayondagilar va oxirgi yopilganlar</footer>
  </>;
}

const minutes = (sec: number | null): string => (sec === null ? '' : `${Math.max(1, Math.round(sec / 60))} daq`);
function Way({ p, d, reload }: { p: CouriersProps; d: Delivery; reload: () => Promise<void> }): JSX.Element {
  const [give, setGive] = useState(false);
  const [lost, setLost] = useState(false);
  const [text, chip] = DELIVERY[d.status] ?? [d.status, ''];
  const st = d.stats, leg = (sec: number | null, m: number | null): string => [minutes(sec), m === null ? '' : road(m)].filter(Boolean).join(', ');
  const steps: Array<[string | null, string, string]> = [[d.searchStartedAt, 'Kuryer qidirildi', d.roundNo > 1 ? `${d.roundNo}-aylanma` : ''], [d.assignedAt, 'Kuryer oldi', d.courier?.name ?? ''], [d.pickedUpAt, 'Taomni oldi', st ? leg(st.toRestaurantSec, st.toRestaurantDistanceM) : ''], [d.deliveredAt, 'Yetkazdi', st ? leg(st.toCustomerSec, st.toCustomerDistanceM) : ''], [d.lostAt, 'Kuryer yöqoldi', '']];
  const open = async (): Promise<void> => { const o = await p.store.findOrder(d.orderCode); if (o) p.onOrder(o, false); else p.say(`${d.orderCode}: buyurtma oçilmadi`); };
  return (
    <aside className="card" aria-label={`Yetkaziş ${d.orderCode}`}>
      <Head><span className="what sel"><b>{d.orderCode}</b><span>{d.restaurant.name}</span></span><span className={`chip ${chip}`}>{text}</span></Head>
      <div className="scroll">
        {deliveryWarnings(d).map(w => <div key={w.text} className={`note ${w.bad ? 'red' : ''}`}><b>{w.text}</b></div>)}
        <div className="story"><ol>{steps.filter(x => x[0]).map(([at, t, more]) => <li key={t}><b>{clock(at)} {t}</b>{more && <span>{more}</span>}</li>)}</ol></div>
        {st && (st.avgSpeedKmh !== null || (st.maxGapSec ?? 0) >= 60) && <p className="hintline">{[st.avgSpeedKmh === null ? '' : `örtaça ${Math.round(st.avgSpeedKmh)} km/soat`, (st.maxGapSec ?? 0) >= 60 ? `aloqa ${minutes(st.maxGapSec)} uzilgan` : ''].filter(Boolean).join(', ')}</p>}
        <div><div className="fact"><span>Manzil</span><b>{d.delivery.addressText}</b></div><div className="fact"><span>Tölov</span><b>{d.paymentMethod === 'CASH' ? 'naqd' : 'karta'}</b></div><div className="fact"><span>Taom</span><b>{som(d.foodTotalSom)}</b></div><div className="fact"><span>Yetkaziş haqi</span><b>{som(d.deliveryFeeSom)}</b></div><div className="fact"><span>Şundan DS uluşi</span><b>{som(d.dsShareSom)}</b></div>
          {d.courierLastLocationAt && deliveryOpen(d) && <div className="fact"><span>Oxirgi joyi kelgan</span><b>{stamp(d.courierLastLocationAt)}</b></div>}</div>
      </div>
      <div className="two2">{d.courier && <button type="button" className="btn" onClick={() => p.onCall({ name: d.courier!.name, phone: d.courier!.phone })}><Icon n="phone" s={17} />Kuryer</button>}{d.delivery.phone && <button type="button" className="btn" onClick={() => p.onCall({ name: 'Mijoz', phone: d.delivery.phone! })}><Icon n="phone" s={17} />Mijoz</button>}
        <button type="button" className="btn" onClick={() => void open()}><Icon n="map" s={17} />Buyurtma</button>{canLose(d) && <button type="button" className="btn reddish" onClick={() => setLost(true)}><Icon n="warn" s={17} />Kuryer yöqoldi</button>}</div>
      {canAssign(d) && <button type="button" className="btn primary wide" onClick={() => setGive(true)}>{d.courier ? 'Kuryerni almaştiriş' : 'Kuryer biriktiriş'}</button>}
      {give && <GiveDialog p={p} d={d} reload={reload} onClose={() => setGive(false)} />}
      {lost && <LostDialog p={p} d={d} reload={reload} onClose={() => setLost(false)} />}
    </aside>
  );
}

function GiveDialog({ p, d, reload, onClose }: { p: CouriersProps; d: Delivery; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const q = usePoll<{ couriers: CourierFull[] }>(x => p.store.api.get(x), '/couriers', 0, true);
  const [who, setWho] = useState<string | null>(null);
  const act = useSend(p.store, reload);
  const live = new Map((p.s.couriers?.couriers ?? []).map(c => [c.id, c]));
  const list = (q.data?.couriers ?? []).filter(c => c.isActive && !blockText(c.blockedUntil) && c.id !== d.courier?.id);
  return (
    <Dialog title={`${d.orderCode}: kimga beramiz?`} text={d.courier ? `Hozir ${d.courier.name}da. Undan olinadi va yangisiga xabar boradi.` : 'Tanlangan kuryerga buyurtma darhol biriktiriladi.'} go="Biriktiriş" disabled={!who} busy={act.busy} error={act.error} onClose={onClose}
      onGo={() => void act.send<{ courierName: string }>('POST', `/courier-deliveries/${d.id}/assign`, { courierId: who }, r => { p.say(`${d.orderCode}: ${r.courierName}ga berildi`); onClose(); })}>
      <div className="options" role="radiogroup" aria-label="Kuryer">{list.map(c => { const x = courierState(c, live.get(c.id) ?? null); return <button key={c.id} type="button" role="radio" aria-checked={who === c.id} onClick={() => setWho(c.id)}><b>{c.name}</b><Dot tone={x.dot}>{x.text}</Dot></button>; })}
        {!list.length && <p className="empty">{q.data ? 'Boşqa faol kuryer yöq.' : q.error ?? 'Yuklanmoqda…'}</p>}</div>
    </Dialog>
  );
}

function LostDialog({ p, d, reload, onClose }: { p: CouriersProps; d: Delivery; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const food = d.status === 'PICKED_UP', name = d.courier?.name ?? 'kuryer';
  const [again, setAgain] = useState(true);
  const [debt, setDebt] = useState(num(lostDebt(d)));
  const [note, setNote] = useState('');
  const act = useSend(p.store, reload);
  const n = typedSom(debt), bad = food && !within(n, [0, 100_000_000]);
  return (
    <Dialog danger title={`${d.orderCode}: kuryer yöqoldimi?`} text={food ? `Taom ${name}da. Yetkaziş yopiladi, kuryer özingiz oçguningizça bloklanadi va qarzi yoziladi.` : `Taom hali olinmagan. Buyurtma qayta qidiruvga tuşadi, ${name}ga ogohlantiriş yoziladi.`} go="Ha, yöqoldi" disabled={bad} busy={act.busy} error={act.error} onClose={onClose}
      onGo={() => void act.send<{ changed: boolean; redispatched: boolean }>('POST', `/courier-deliveries/${d.id}/lost`, { redispatch: food ? again : true, debtSom: food ? n : null, note: note.trim() || null }, r => {
        p.say(!r.changed ? `${d.orderCode}: allaqaçon belgilangan` : !food || r.redispatched ? `${d.orderCode}: yangi kuryer qidirilyapti${food ? '. Restoranga qayta tayyorlaşni ayting' : ''}` : `${d.orderCode}: yöqolgan deb belgilandi, ${name} bloklandi`); onClose(); })}>
      {food && <><span className="lab">Keyin nima bölsin</span><Chips label="Keyin nima bölsin" list={[['yes', 'Yangi kuryer qidiriş'], ['no', 'Qayta yubormaslik']]} value={again ? 'yes' : 'no'} onPick={v => setAgain(v === 'yes')} />
        <Field label="Kuryer qarzi" value={debt} onChange={setDebt} unit="söm" max={12} error={bad ? '0 dan 100 000 000 gaça' : null} hint={d.paymentMethod === 'CASH' ? 'Naqd: restoranga kuryerning özi tölagan, odatda 0.' : 'Karta: taom puli mijozdan olingan.'} /></>}
      <Field label="Izoh, şart emas" value={note} onChange={setNote} max={300} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- numbers
const min = (n: number | null): string => (n === null ? '' : `${Math.round(n)} daq`);
function Stats({ p, bar }: { p: CouriersProps; bar: Bar }): JSX.Element {
  const [days, setDays] = useState(30);
  const q = usePoll<CourierStats>(x => p.store.api.get(x), `/courier-stats?days=${days}`, 60_000, p.on);
  const d = q.data;
  const most = Math.max(1, ...(d?.couriers ?? []).map(c => c.deliveries)), top = Math.max(1, ...(d?.groups ?? []).map(g => g.deliveries));
  const sum = (f: 'lost' | 'noShow' | 'disputes' | 'suspicious'): number => (d?.couriers ?? []).reduce((n, c) => n + c[f], 0);
  const count = (n: number, bad: boolean): JSX.Element => <span role="cell" className={n ? (bad ? 'bad' : 'warn') : 'soft'}>{n}</span>;
  const Bar2 = ({ n, of }: { n: number; of: number }): JSX.Element => <span role="cell" className="meter2"><b>{n}</b><i><u style={{ width: `${(n / of) * 100}%` }} /></i></span>;
  return <>
    {bar(<><Old error={d ? q.error : null} /><div className="tabs2" role="tablist" aria-label="Davr">{[7, 30, 90].map(n => <button key={n} type="button" role="tab" aria-selected={days === n} onClick={() => setDays(n)}>{n} kun</button>)}</div></>)}
    {!d || d.deliveries === 0 ? <div className="grid"><Empty error={d ? null : q.error} wait={!d} title="Hali statistika yöq" text="Yetkaziş yopilgandan 2 daqiqa keyin yöli va vaqti şu yerga qöşiladi." /></div> : <>
      <div className="tiles six"><Tile label={`Yetkazildi, ${days} kun`} value={`${d.deliveries} ta`} /><Tile label="Mijoz «olmadim» degan" value={`${sum('disputes')} ta`} /><Tile label="Mijozdan uzoqda yopilgan" value={`${sum('suspicious')} ta`} /><Tile label="Mijoz çiqmagan" value={`${sum('noShow')} ta`} /></div>
      <div className="grid stats1" role="table" aria-label="Kuryerlar böyiça"><div className="tr head" role="row">{['Kuryer', 'Yetkazdi', 'Mijozga', 'Tezlik', 'Mijoz çiqmagan', '«Olmadim»', 'Uzoqda', 'Yöqolgan'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{d.couriers.map(c => <div key={c.courierId} className="tr" role="row"><b role="cell">{c.name}</b><Bar2 n={c.deliveries} of={most} /><span role="cell">{min(c.medianToCustomerMin)}</span><span role="cell">{c.medianSpeedKmh === null ? '' : `${Math.round(c.medianSpeedKmh)} km/soat`}</span>{count(c.noShow, false)}{count(c.disputes, true)}{count(c.suspicious, true)}{count(c.lost, true)}</div>)}</div></div>
      <div className="grid stats2" role="table" aria-label="Yönalişlar böyiça"><div className="tr head" role="row">{['Qayerdan qayerga', 'Transport', 'Yetkazdi', 'Restoranga', 'Mijozga', 'Yöl', 'Tezlik'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{[...d.groups].sort((a, b) => b.deliveries - a.deliveries).map(g => <div key={g.fromZoneId + g.toZoneId + g.transport} className="tr" role="row"><b role="cell">{d.zones[g.fromZoneId] ?? 'zonasiz'}dan {d.zones[g.toZoneId] ?? 'zonasiz'}ga</b><span role="cell">{transportText(g.transport)}</span><Bar2 n={g.deliveries} of={top} /><span role="cell">{min(g.medianToRestaurantMin)}</span><span role="cell">{min(g.medianToCustomerMin)}</span><span role="cell">{g.medianDistanceM === null ? '' : road(g.medianDistanceM)}</span><span role="cell">{g.medianSpeedKmh === null ? '' : `${Math.round(g.medianSpeedKmh)} km/soat`}</span></div>)}</div></div>
      <footer className="keys">Vaqt va tezlik: odatdagisi, yarmi bundan tez, yarmi sekin</footer></>}
  </>;
}
