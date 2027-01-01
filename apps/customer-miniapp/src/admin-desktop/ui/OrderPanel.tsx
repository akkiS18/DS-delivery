import { useEffect, useRef, useState } from 'react';
import type { LatLng } from '../../lib/mapConfig';
import { actBody, ADDRESS, actionText, buttonsOf, EMPTY_DRAFT, missingOf, REASONS, REJECT_REASONS, type Draft } from '../core/actions';
import { failText } from '../core/errors';
import { clock, num, phoneText, road, som, stamp } from '../core/format';
import { ageNow } from '../core/problems';
import { arcTo, payText, roadOf, shortageText } from '../core/road';
import type { State, Store } from '../core/store';
import type { AddressPrice, CourierRow, Order, Problem, TaxiCompany, Thread } from '../core/types';
import { Icon, iconPath, type IconName } from './icons';
import { IconButton, type Call } from './parts';

export type PanelTab = 'order' | 'chat' | 'steps';
export interface PanelProps {
  store: Store; s: State; o: Order; now: number; tab: PanelTab; action: string | null; place: LatLng | null;
  onTab: (t: PanelTab) => void; onAction: (a: string | null) => void; onClose: () => void; onCall: (c: Call) => void; say: (t: string) => void;
}

function Arc({ o, problem, age, now }: { o: Order; problem: Problem | null; age: number | null; now: number }): JSX.Element | null {
  const r = roadOf(o, problem?.kind ?? null, age, now);
  if (!r) return null;
  const c = { RUNNING: 'var(--blue)', URGENT: 'var(--red)', DELIVERED: 'var(--green)', CLOSED: 'var(--sub)' }[r.look];
  const a = arcTo(r.at);
  return (
    <div className="arc" style={{ color: c }}>
      <svg viewBox="0 0 340 113" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 76Q170 -34 322 76" stroke="var(--deep)" strokeWidth="6" /><path d={a.path} stroke="currentColor" strokeWidth="6" />
        <circle cx="18" cy="76" r="16" fill="currentColor" /><circle cx="322" cy="76" r="16" fill={r.at === 1 ? 'currentColor' : 'var(--deep)'} />
        <path d={iconPath('shop')} transform="translate(9 67) scale(.75)" stroke="#fff" strokeWidth="2" />
        {r.at < 1 && <path d={iconPath('pin')} transform="translate(313 67) scale(.75)" stroke="var(--sub)" strokeWidth="2" />}
        <g transform={`translate(${a.x} ${a.y})`}><circle r="17" fill="#fff" stroke="currentColor" strokeWidth="3" /><path d={iconPath(r.mark)} transform="translate(-9.5 -9.5) scale(.79)" stroke="currentColor" strokeWidth="2" /></g>
      </svg>
      <div><strong>{r.figure} <small>{r.unit}</small></strong><b>{r.title}</b><span>{r.note}</span></div>
    </div>
  );
}

function Contact({ icon, name, sub, phone, onCall, selectable }: { icon: IconName; name: string; sub: string; phone?: string | null; onCall?: (c: Call) => void; selectable?: boolean }): JSX.Element {
  return (
    <div className="contact"><span className="mark"><Icon n={icon} s={18} /></span><span className={`what${selectable ? ' sel' : ''}`}><b title={name}>{name}</b><span>{sub}</span></span>
      {phone && onCall && <IconButton n="phone" label={`${name}: qönğiroq uçun QR kod`} className="call" onClick={() => onCall({ name, phone })} />}</div>
  );
}

const CHANNEL = { TELEGRAM: 'Telegram', APP: 'ilova', APP_OR_TELEGRAM: 'ilova yoki Telegram' } as const;

function Details({ s, o, onCall }: { s: State; o: Order; onCall: (c: Call) => void }): JSX.Element {
  const c = o.customer, d = o.delivery;
  const courier = s.couriers?.couriers.find(k => k.active.some(a => a.orderCode === o.code)) ?? null;
  const gone = shortageText(o);
  const food = o.items.reduce((n, i) => n + i.subtotalSom, 0);
  return (
    <>
      <Contact icon="shop" name={o.restaurantName} sub={o.restaurantPhone ? phoneText(o.restaurantPhone) : 'Telefoni kiritilmagan'} phone={o.restaurantPhone} onCall={onCall} />
      {o.restaurantPhone2 && <Contact icon="phone" name="Ikkinçi raqam" sub={phoneText(o.restaurantPhone2)} phone={o.restaurantPhone2} onCall={x => onCall({ ...x, name: o.restaurantName })} />}
      <Contact icon="user" name={c.name ?? 'Ismi yozilmagan'} sub={[c.phone ? phoneText(c.phone) : 'Telefoni yöq', `${c.earlierOrders + 1}-buyurtmasi`].join(', ')} phone={c.phone} onCall={onCall} />
      {(d.courierName ?? courier) && <Contact icon="bag" name={`Kuryer ${d.courierName ?? courier!.name}`} sub={courier ? phoneText(courier.phone) : 'DS kuryer'} phone={courier?.phone} onCall={onCall} />}
      {d.mode === 'TAXI' && d.taxiCompany && <Contact icon="car" name={d.taxiCompany} sub="Taksi kompaniyasi" />}
      <Contact icon="pin" selectable name={d.mode === 'PICKUP' ? 'Restorandan olib ketadi' : d.address} sub={d.mode === 'PICKUP' ? 'Yetkaziş yöq' : d.roadM === null ? 'Yöl masofasi nomalum' : `${road(d.roadM)} maşina yölida`} />
      <div className="items">
        {o.items.map((i, n) => <div key={n}><span>{i.quantity} × {i.name}</span><span>{num(i.subtotalSom)}</span></div>)}
        {o.totalSom - food > 0 && <div><span>Qöşimça (idiş, xizmat)</span><span>{num(o.totalSom - food)}</span></div>}
        {gone && <p className={gone.warn ? 'warn' : ''}>{gone.text}</p>}
      </div>
      <p className="foot">Tuşgan vaqti: {stamp(o.createdAt)}, {CHANNEL[c.channel]}{o.rating ? `. Baho: ${o.rating}` : ''}</p>
    </>
  );
}

const newKey = (): string => crypto.randomUUID();

function Chat({ store, o }: { store: Store; o: Order }): JSX.Element {
  const [ticket, setTicket] = useState(o.openTicketId);
  const [thread, setThread] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The same key goes with every retry of the same text, so the customer never gets it twice. */
  const pending = useRef<{ text: string; key: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { setTicket(t => o.openTicketId ?? t); }, [o.openTicketId]);
  useEffect(() => {
    if (!ticket) return;
    let live = true;
    const load = async (): Promise<void> => { const r = await store.api.get<Thread>(`/tickets/${ticket}`); if (live) { if (r.ok) setThread(r.data); else if (r.status) setError(failText(r)); } };
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => { live = false; clearInterval(t); };
  }, [ticket, store]);
  const count = thread?.messages.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count]);

  const send = async (): Promise<void> => {
    const t = text.trim();
    if (!t || busy) return;
    if (pending.current?.text !== t) pending.current = { text: t, key: newKey() };
    setBusy(true); setError(null);
    const r = await store.api.post<{ ticketId: string }>(`/orders/${o.code}/chat`, { clientKey: pending.current.key, text: t });
    setBusy(false);
    if (!r.ok) { setError(failText(r)); return; }
    pending.current = null;
    setText(''); setTicket(r.data.ticketId);
    const fresh = await store.api.get<Thread>(`/tickets/${r.data.ticketId}`);
    if (fresh.ok) setThread(fresh.data);
  };
  return (
    <>
      <div className="body chat">
        {!ticket && <p className="empty"><b>Hali yozişma yöq</b>Birinçi xabarni yozsangiz, mijozga Telegram yoki ilovasiga boradi.</p>}
        {thread?.messages.map(m => <div key={m.id} className={`msg ${m.from === 'ADMIN' ? 'mine' : ''}${m.deleted ? ' gone' : ''}`}>{m.text}<small>{m.byName ? `${m.byName}, ` : ''}{clock(m.at)}{m.failed ? ', yetib bormadi' : ''}</small></div>)}
        <div ref={end} />
      </div>
      <div className="bottom">
        {error && <div className="fail" role="alert">{error}</div>}
        <form className="row" onSubmit={e => { e.preventDefault(); void send(); }}>
          <input aria-label="Mijozga xabar" placeholder="Mijozga yozing" maxLength={1000} value={text} onChange={e => setText(e.target.value)} />
          <button type="submit" className="btn primary square" aria-label="Yuboriş" disabled={busy || !text.trim()}><Icon n="send" s={18} /></button>
        </form>
      </div>
    </>
  );
}

const Chips = ({ list, value, onPick, busy }: { list: ReadonlyArray<readonly [string, string]>; value: string | null; onPick: (v: string) => void; busy: boolean }): JSX.Element => (
  <div className="chips" role="radiogroup">{list.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={value === k} disabled={busy} onClick={() => onPick(k)}>{t}</button>)}</div>
);

/** One question before anything is pressed for a restaurant, a taxi or a courier. The server checks everything again. */
function ActionForm({ store, s, o, action, onBack, onDone }: { store: Store; s: State; o: Order; action: string; onBack: () => void; onDone: (t: string) => void }): JSX.Element {
  const t = actionText(action)!;
  const [d, setD] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [couriers, setCouriers] = useState<CourierRow[] | null>(null);
  const [taxis, setTaxis] = useState<TaxiCompany[] | null>(null);
  const put = (p: Partial<Draft>): void => { setD(x => ({ ...x, ...p })); setError(null); };
  useEffect(() => {
    let live = true;
    void (async () => {
      if (action === 'ASSIGN_COURIER') { const r = await store.api.get<{ couriers: CourierRow[] }>('/couriers'); if (live) { if (r.ok) setCouriers(r.data.couriers); else setError(failText(r)); } }
      if (action === 'SWITCH_TO_TAXI') { const r = await store.api.get<{ companies: TaxiCompany[] }>('/taxi/companies'); if (live) { if (r.ok) setTaxis(r.data.companies); else setError(failText(r)); } }
    })();
    return () => { live = false; };
  }, [action, store]);
  const missing = missingOf(action, o, d);
  const go = async (): Promise<void> => {
    if (busy || missing) return;
    setBusy(true); setError(null);
    const r = await store.api.post(`/orders/${o.code}/act`, actBody(action, o, d));
    await store.refresh(); // done or refused: either way this picture is old now
    setBusy(false);
    if (r.ok) onDone(`${o.code}: ${t.label.toLowerCase()}, bajarildi`); else setError(failText(r));
  };
  const who = (couriers ?? []).filter(c => c.isActive && !c.blockedUntil).sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
  const cabs = (taxis ?? []).filter(c => c.isActive && c.reachable);
  const carries = (id: string): number => s.couriers?.couriers.find(c => c.id === id)?.activeCount ?? 0;
  return (
    <div className="ask">
      <b>{t.label}</b>
      <p>{t.effect}{t.final ? ' Bu qaytarilmaydi.' : ''}</p>
      {action === 'REJECT' && <><h3>Mijoz köradigan sabab</h3><Chips list={REJECT_REASONS} value={d.rejectReason} busy={busy} onPick={rejectReason => put({ rejectReason })} /></>}
      {action === 'ASSIGN_COURIER' && <>
        {couriers === null && !error && <p>Kuryerlar yuklanmoqda…</p>}
        {couriers !== null && !who.length && <p className="warn">Faol kuryer yöq.</p>}
        <div className="cards2" role="radiogroup" aria-label="Kuryer">{who.map(c => <button key={c.id} type="button" role="radio" aria-checked={d.courierId === c.id} disabled={busy} onClick={() => put({ courierId: c.id })}><b>{c.name}</b><span>{!c.isOnline ? 'liniyada emas' : carries(c.id) ? `liniyada, ${carries(c.id)} ta buyurtmasi bor` : 'liniyada, böş'}</span></button>)}</div>
        {o.delivery.mode !== 'COURIER' && <input aria-label="Yetkaziş haqi" inputMode="numeric" placeholder="Yetkaziş haqi, söm (böş qolsa tarif böyiça)" value={d.fee} disabled={busy} onChange={e => put({ fee: e.target.value.replace(/\D/g, '').slice(0, 7) })} />}
      </>}
      {action === 'SWITCH_TO_TAXI' && <>
        {taxis === null && !error && <p>Taksi kompaniyalari yuklanmoqda…</p>}
        {taxis !== null && !cabs.length && <p className="warn">Faol taksi kompaniyasi yöq.</p>}
        <div className="cards2" role="radiogroup" aria-label="Taksi kompaniyasi">{cabs.map(c => <button key={c.id} type="button" role="radio" aria-checked={d.taxiCompanyId === c.id} disabled={busy} onClick={() => put({ taxiCompanyId: c.id })}><b>{c.name}</b></button>)}</div>
      </>}
      <h3>Nega siz bosyapsiz</h3>
      <Chips list={REASONS} value={d.reason} busy={busy} onPick={reason => put({ reason })} />
      <input aria-label="Izoh" placeholder="Izoh (ixtiyoriy)" maxLength={300} value={d.note} disabled={busy} onChange={e => put({ note: e.target.value })} />
      {error && <div className="fail" role="alert">{error}</div>}
      <div className="row"><button type="button" className={`btn grow ${t.danger ? 'danger' : 'primary'}`} disabled={busy || Boolean(missing)} title={missing ?? undefined} onClick={() => void go()}>{busy ? 'Kuting…' : t.confirm}</button><button type="button" className="btn" disabled={busy} onClick={onBack}>Orqaga</button></div>
    </div>
  );
}

/** "Manzil özgardi": the place is marked on the map, the server names the price, the customer agrees by phone, confirm. */
function AddressForm({ store, o, place, onBack, onDone }: { store: Store; o: Order; place: LatLng | null; onBack: () => void; onDone: (t: string) => void }): JSX.Element {
  const [arrived, setArrived] = useState<boolean | null>(null);
  const [price, setPrice] = useState<AddressPrice | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    setPrice(null);
    if (!place || arrived === null) return;
    let live = true;
    void store.api.post<AddressPrice>(`/orders/${o.code}/address/preview`, { ...place, arrived }).then(r => { if (live) { if (r.ok) setPrice(r.data); else setError(failText(r)); } });
    return () => { live = false; };
  }, [place, arrived, again, o.code, store]);
  const go = async (): Promise<void> => {
    if (!place || !price || arrived === null || busy) return;
    setBusy(true); setError(null);
    const r = await store.api.post(`/orders/${o.code}/address`, { ...place, arrived, expectedSom: price.newSom, ...(note.trim() ? { note: note.trim() } : {}) });
    await store.refresh();
    setBusy(false);
    if (r.ok) onDone(`${o.code}: manzil özgardi, yöl haqi ${som(price.newSom)}`); else { setError(failText(r)); setAgain(n => n + 1); }
  };
  const p = price;
  return (
    <div className="ask">
      <b>Manzil özgardi</b>
      <p>{place ? 'Joy belgilandi. Kerak bölsa, belgini xaritada suring.' : 'Xaritada yangi joyni bosing yoki belgini suring.'}</p>
      {place && <>
        <h3>Haydovçi eski manzilga borib bölganmi?</h3>
        <Chips list={[['no', 'Yöq, hali bormagan'], ['yes', 'Ha, borib bölgan']]} value={arrived === null ? null : arrived ? 'yes' : 'no'} busy={busy} onPick={v => { setError(null); setArrived(v === 'yes'); }} />
      </>}
      {place && arrived !== null && !p && !error && <p>Narx hisoblanmoqda…</p>}
      {p && <div className="price"><strong>{som(p.newSom)}</strong>
        {p.oldSom !== null && <span>Avvalgi yöl haqi: {som(p.oldSom)}</span>}
        {p.onCardSom !== null && <span>Kartada tölangan: {som(p.onCardSom)}</span>}
        <span>{p.onCardSom !== null && p.collectSom === 0 ? 'Eşik oldida pul olinmaydi.' : `Mijoz eşik oldida jami beradi: ${som(p.collectSom)}`}</span>
        {p.onCardSom !== null && p.onCardSom > p.newSom && <span className="warn">Ortiqça tölangan: {som(p.onCardSom - p.newSom)}. Mijozga qaytariş kerak bölişi mumkin.</span>}
        <span>{o.delivery.mode === 'TAXI' ? 'Taksi operatoriga qönğiroq qilib, yangi manzil va narxni ayting.' : 'Kuryer ilovasida manzil va narx özi yangilanadi.'}</span></div>}
      {place && <input aria-label="Möljal" placeholder="Möljal (ixtiyoriy)" maxLength={120} value={note} disabled={busy} onChange={e => setNote(e.target.value)} />}
      {error && <div className="fail" role="alert">{error}</div>}
      <div className="row"><button type="button" className="btn primary grow" disabled={!p || busy} onClick={() => void go()}>{busy ? 'Kuting…' : 'Mijoz rozi'}</button><button type="button" className="btn" disabled={busy} onClick={onBack}>Orqaga</button></div>
    </div>
  );
}

export function OrderPanel({ store, s, o, now, tab, action, place, onTab, onAction, onClose, onCall, say }: PanelProps): JSX.Element {
  const problems = s.merged.byOrder.get(o.code) ?? [];
  const problem = problems.find(p => !p.acked) ?? null;
  const shown = problem ?? problems[0] ?? null;
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMore(false); }, [o.code]);
  const buttons = buttonsOf(o, problem?.kind ?? null);
  const visible = more ? buttons : buttons.slice(0, 3);
  const mark = async (job: Promise<string | null>): Promise<void> => { setBusy(true); const e = await job; setBusy(false); if (e) say(e); };
  const done = (t: string): void => { onAction(null); say(t); };
  return (
    <section className="panel float" aria-label={`Buyurtma ${o.code}`}>
      <header><h1>{o.code}</h1><span className="chip">{payText(o.paymentMethod)}</span><b>{som(o.totalSom)}</b><IconButton n="x" label="Panelni yopiş" onClick={onClose} /></header>
      {shown && <div className="alert" data-acked={shown.acked}><Icon n="warn" s={20} /><b>{shown.title}</b>
        {!shown.acked && <button type="button" disabled={busy} onClick={() => void mark(store.ack(shown.key))}>Kördim</button>}
        {shown.acked && shown.resolvable && <button type="button" disabled={busy} onClick={() => void mark(store.resolve(shown.key))}>Hal qilindi</button>}</div>}
      <div className="tabs" role="tablist">{([['order', 'Buyurtma'], ['chat', 'Çat'], ['steps', 'Nima böldi']] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => onTab(k)}>{t}</button>)}</div>
      {tab === 'chat' ? <Chat key={o.code} store={store} o={o} /> : <>
        <div className="body">
          {tab === 'order' ? <><Arc o={o} problem={problem} age={problem ? ageNow(problem, s.attentionAt, now) : null} now={now} /><Details s={s} o={o} onCall={onCall} /></>
            : <ol className="steps">{o.steps.map((x, i) => <li key={i}><b>{clock(x.at)}</b><span>{x.text}</span></li>)}</ol>}
        </div>
        {(buttons.length > 0 || action) && <div className="bottom">
          {action === ADDRESS ? <AddressForm key={o.code} store={store} o={o} place={place} onBack={() => onAction(null)} onDone={done} />
            : action && actionText(action) ? <ActionForm key={o.code + action} store={store} s={s} o={o} action={action} onBack={() => onAction(null)} onDone={done} />
              : <div className="acts">{visible.map((a, i) => <button key={a} type="button" className={`btn ${i === 0 ? 'primary first' : actionText(a)!.danger ? 'reddish' : ''}`} onClick={() => onAction(a)}>{i === 0 ? actionText(a)!.label : actionText(a)!.short}<kbd>{i + 1}</kbd></button>)}
                {buttons.length > 3 && !more && <IconButton n="more" label="Yana amallar" className="btn square" onClick={() => setMore(true)} />}</div>}
        </div>}
      </>}
    </section>
  );
}
