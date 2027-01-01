import { useEffect, useRef, useState } from 'react';
import { failText } from '../core/errors';
import { dayOf, num, phoneText, som } from '../core/format';
import type { State, Store } from '../core/store';
import type { CustomerDetail, CustomerProfile, CustomerRow, Directory, DirectoryRow, Order } from '../core/types';
import { Icon } from './icons';
import { Avatar, IconButton, useEsc, useKeys, usePoll, type Call } from './parts';

type Filter = 'ALL' | 'CASH_OFF' | 'BLOCKED';
type Ask = 'cashOn' | 'cashOff' | 'block' | 'unblock';
const ASK: Record<Ask, { title: string; text: string; go: string; done: string; danger: boolean }> = {
  cashOn: { title: 'Naqdni oçiş', text: 'Ogohlantirişlar bekor qilinadi, mijoz yana naqd buyurtma bera oladi.', go: 'Naqdni oçiş', done: 'naqd tölov oçildi', danger: false },
  cashOff: { title: 'Naqdni yopiş', text: 'Ogohlantiriş beriladi: mijoz faqat karta bilan buyurtma qila oladi. 5 ta ogohlantirişda özi bloklanadi.', go: 'Naqdni yopiş', done: 'naqd tölov yopildi', danger: true },
  block: { title: 'Mijozni bloklaş', text: 'Mijoz umuman buyurtma bera olmaydi. Buni keyin qaytarsa böladi.', go: 'Bloklaş', done: 'bloklandi', danger: true },
  unblock: { title: 'Blokdan çiqariş', text: 'Mijoz yana buyurtma bera oladi.', go: 'Blokdan çiqariş', done: 'blokdan çiqdi', danger: false },
};
const NOTE_MIN = 10;
/** Order statuses as one short word for the list of the last orders. */
const ended = (st: string): string | null => (['COMPLETED', 'DELIVERY_ASSUMED'].includes(st) ? null : ['RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED'].includes(st) ? 'rad etildi' : /CANCEL|EXPIRED|FAILED/.test(st) ? 'bekor' : 'jarayonda');
const CHANNEL = { TELEGRAM: 'Telegram', APP: 'Ilova', APP_OR_TELEGRAM: 'Ilova yoki Telegram' } as const;

export interface CustomersProps {
  store: Store; s: State; on: boolean; target: { id: string; n: number } | null; say: (t: string) => void;
  onCall: (c: Call) => void; onOrder: (o: Order, chat: boolean) => void; onNewOrder: (customerId: string) => void;
}

function Card({ id, row, p, onChanged }: { id: string; row: DirectoryRow | null; p: CustomersProps; onChanged: () => void }): JSX.Element {
  const { store, on, say } = p;
  const d = usePoll<CustomerDetail>(x => store.api.get(x), `/customers/${id}`, 0, on);
  const f = usePoll<CustomerProfile>(x => store.api.get(x), `/customers/${id}/profile`, 0, on);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEsc(on && ask !== null, () => { setAsk(null); return true; });
  const c = d.data;
  if (!c) return <aside className="card"><p className="empty">{d.error ?? 'Yuklanmoqda…'}</p></aside>;
  const name = c.name ?? 'Ismi yozilmagan';
  const strikes = c.strikeLines.filter(x => !x.revokedAt);
  const open = (a: Ask): void => { setAsk(a); setNote(''); setError(null); };
  const go = async (): Promise<void> => {
    if (!ask || busy || note.trim().length < NOTE_MIN) return;
    setBusy(true); setError(null);
    const body = { note: note.trim() };
    let bad: string | null = null;
    if (ask === 'cashOn') {
      for (const x of strikes) { const r = await store.api.post(`/customers/${id}/strikes/${x.id}/revoke`, body); if (!r.ok && r.error !== 'CHANGED') { bad = failText(r); break; } }
    } else {
      const r = await store.api.post(`/customers/${id}/${ask === 'cashOff' ? 'strikes' : ask}`, body);
      if (!r.ok) bad = failText(r);
    }
    await Promise.all([d.reload(), f.reload()]);
    onChanged(); setBusy(false);
    if (bad) { setError(bad); return; }
    setAsk(null); say(`${name}: ${ASK[ask].done}`);
  };
  const openOrder = async (code: string, chat: boolean): Promise<void> => { const o = await store.findOrder(code); if (o) p.onOrder(o, chat); else say(`${code}: buyurtma oçilmadi`); };
  const last = c.recentOrders[0];
  const t = ask ? ASK[ask] : null;
  return (
    <aside className="card" aria-label={`Mijoz: ${name}`}>
      <header><Avatar name={name} s={44} /><span className="what sel"><b>{name}</b><span>{c.phone ? phoneText(c.phone) : 'Telefoni yöq'}</span></span>
        {c.phone && <IconButton n="phone" label="Qönğiroq uçun QR kod" className="btn" onClick={() => p.onCall({ name, phone: c.phone! })} />}
        {last && <IconButton n="chat" label="Mijozga yoziş" className="btn" onClick={() => void openOrder(last.code, true)} />}</header>
      <div className="scroll">
        {c.blocked ? <div className="note red"><b>Bloklangan</b>{c.blockNote ?? `${strikes.length} ta ogohlantiriş sababli özi bloklangan.`}</div>
          : !c.cashAllowed && <div className="note"><b>Naqd tölov yopiq</b>{strikes.length ? <>{strikes.length} ta ogohlantiriş: {strikes.slice(0, 2).map(x => [dayOf(x.createdAt), x.orderCode, x.note].filter(Boolean).join(', ')).join('; ')}.</> : 'Şu telefon raqamli boşqa hisobda ogohlantiriş bor: uni oça olmaysiz, avval uşa hisobni toping.'} Faqat karta bilan buyurtma bera oladi.</div>}
        {t ? <div className="ask"><b>{t.title}</b><p>{t.text}</p>
          <textarea autoFocus rows={3} aria-label="Sabab" placeholder="Sababini yozing (kamida 10 belgi)" maxLength={300} value={note} disabled={busy} onChange={e => setNote(e.target.value)} />
          {error && <div className="fail" role="alert">{error}</div>}
          <div className="row"><button type="button" className={`btn grow ${t.danger ? 'danger' : 'primary'}`} disabled={busy || note.trim().length < NOTE_MIN} onClick={() => void go()}>{busy ? 'Kuting…' : t.go}</button><button type="button" className="btn" disabled={busy} onClick={() => setAsk(null)}>Orqaga</button></div></div>
          : <div className="row two">
            {c.cashAllowed ? <button type="button" className="btn grow" onClick={() => open('cashOff')}>Naqdni yopiş</button> : strikes.length > 0 && <button type="button" className="btn grow" onClick={() => open('cashOn')}>Naqdni oçiş</button>}
            {c.manuallyBlocked ? <button type="button" className="btn grow" onClick={() => open('unblock')}>Blokdan çiqariş</button> : !c.blocked && <button type="button" className="btn grow reddish" onClick={() => open('block')}>Bloklaş</button>}</div>}
        <hr />
        <div className="fact"><span>Yetkazilgan</span><b>{f.data ? `${f.data.delivered} ta, ${som(f.data.deliveredSom)}` : row ? `${row.delivered} ta` : '—'}</b></div>
        {f.data && <><div className="fact"><span>Bekor qilingan</span><b>{f.data.cancelled} ta</b></div>
          <div className="fact"><span>Oxirgi baho</span><b>{f.data.lastRating ?? 'yöq'}</b></div>
          <div className="fact"><span>Manzillari</span><b>{f.data.places.length} ta</b></div>
          <div className="fact"><span>Qayerdan</span><b>{CHANNEL[f.data.channel]}</b></div></>}
        <hr />
        <h2>Buyurtmalari</h2>
        {c.recentOrders.map(o => <button key={o.code} type="button" className="fact press" onClick={() => void openOrder(o.code, false)}><span>{o.code}, {dayOf(o.at)}</span><b>{ended(o.status) ?? som(o.totalSom)}</b></button>)}
        {!c.recentOrders.length && <p className="hintline">Hali buyurtma bermagan.</p>}
      </div>
      <button type="button" className="btn wide" disabled={c.blocked} onClick={() => p.onNewOrder(id)}><Icon n="plus" s={18} />Şu mijozga buyurtma</button>
    </aside>
  );
}

/** The list an older server can give: no numbers, only people with a warning when nothing is searched. */
const fromOld = (c: CustomerRow): DirectoryRow => ({ id: c.id, name: c.name, phone: c.phone, delivered: -1, deliveredSom: -1, lastOrderAt: null, cashAllowed: c.cashAllowed, blocked: c.blocked });

export function Customers(p: CustomersProps): JSX.Element {
  const { store, on, target } = p;
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [data, setData] = useState<{ rows: DirectoryRow[]; counts: Directory['counts'] | null; next: number | null; old: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0), field = useRef<HTMLInputElement>(null), body = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim().slice(0, 60)), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { if (target) setSel(target.id); }, [target]);
  const load = async (offset: number): Promise<void> => {
    const n = ++asked.current;
    setBusy(true);
    let r = await store.api.get<Directory>(`/customers/directory?${new URLSearchParams({ filter, offset: String(offset), ...(query ? { q: query } : {}) })}`);
    let old = false;
    if (!r.ok && r.status === 404) {
      old = true;
      const o = await store.api.get<{ customers: CustomerRow[] }>(`/customers${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      r = o.ok ? { ok: true, data: { customers: o.data.customers.map(fromOld).filter(c => (filter === 'ALL' ? true : filter === 'BLOCKED' ? c.blocked : !c.cashAllowed && !c.blocked)), counts: { cashOff: 0, blocked: 0 }, nextOffset: null } } : o;
    }
    if (n !== asked.current) return;
    setBusy(false);
    if (!r.ok) { setError(failText(r)); return; }
    const d = r.data;
    setError(null);
    setData(x => { const seen = new Set(d.customers.map(c => c.id)); return { rows: offset && x ? [...x.rows.filter(c => !seen.has(c.id)), ...d.customers] : d.customers, counts: old ? null : d.counts, next: d.nextOffset, old }; });
  };
  useEffect(() => { if (on) void load(0); }, [on, query, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = data?.rows ?? [];
  useKeys(on, (e, typing) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length && !(typing && e.target !== field.current)) {
      e.preventDefault();
      const i = rows.findIndex(c => c.id === sel);
      const next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
      setSel(next.id);
      body.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.code === 'KeyF' && !typing) { e.preventDefault(); field.current?.focus(); }
  });
  const count = (n: number | undefined): string => (n ? ` ${n}` : '');
  return (
    <section className="page table people" hidden={!on} aria-label="Mijozlar">
      <header className="bar"><h1>Mijozlar</h1>
        <label className="field"><Icon n="search" s={17} /><input ref={field} aria-label="Mijozni qidiriş" placeholder="Ism, telefon yoki buyurtma kodi" value={q} onChange={e => setQ(e.target.value)} /></label>
        <div className="tabs2" role="tablist">{([['ALL', 'Hammasi'], ['CASH_OFF', `Naqd yopiq${count(data?.counts?.cashOff)}`], ['BLOCKED', `Bloklangan${count(data?.counts?.blocked)}`]] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>{t}</button>)}</div>
        {data?.old && <span className="hintline">Sonlar server yangilangaç çiqadi. Hozir ism yoki telefon bilan qidiring.</span>}</header>
      <div className="split">
        <div className="grid cust" role="table" aria-label="Mijozlar">
          <div className="tr head" role="row">{['Mijoz', 'Telefon', 'Yetkazilgan', 'Jami, söm', 'Oxirgi marta', 'Holat'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
          <div className="scroll" ref={body} onScroll={e => { const b = e.currentTarget; if (!busy && data?.next && b.scrollTop + b.clientHeight > b.scrollHeight - 200) void load(data.next); }}>
            {rows.map(c => <div key={c.id} className="tr" role="row" data-id={c.id} aria-selected={c.id === sel} onClick={() => setSel(c.id)}>
              <b role="cell" title={c.name ?? ''}>{c.name ?? 'ismsiz'}</b><span role="cell">{c.phone ? phoneText(c.phone) : 'yöq'}</span><span role="cell">{c.delivered < 0 ? '' : c.delivered}</span><span role="cell">{c.deliveredSom < 0 ? '' : num(c.deliveredSom)}</span><span role="cell">{dayOf(c.lastOrderAt)}</span>
              <span role="cell">{c.blocked ? <span className="chip bad">Bloklangan</span> : !c.cashAllowed && <span className="chip warnc">Naqd yopiq</span>}</span></div>)}
            {!rows.length && <p className="empty mid">{error ?? (data ? <><b>Topilmadi</b>Telefonning kamida 4 raqamini yoki ismni yozing.</> : 'Yuklanmoqda…')}</p>}
          </div>
        </div>
        {sel ? <Card key={sel} id={sel} row={rows.find(c => c.id === sel) ?? null} p={p} onChanged={() => void load(0)} /> : <aside className="card"><p className="empty mid"><b>Mijozni tanlang</b>Raqamlari, ogohlantirişlari va buyurtmalari şu yerda çiqadi.</p></aside>}
      </div>
    </section>
  );
}
