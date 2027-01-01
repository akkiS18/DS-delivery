import { useEffect, useRef, useState } from 'react';
import { clock, dayKey, dayName, dayOf, num, phoneText, som, stamp } from '../core/format';
import { dayShort, digits, groupCard, noteOk, PAID_TEXT, paidDifference, paidState, payoutsCsv, type PaidState, type PayoutDay, type PayoutRow, type Payouts } from '../core/money';
import { periodOf, periodText, stepPeriod, type Period } from '../core/period';
import type { State } from '../core/store';
import { Icon } from './icons';
import { CopyBox, Empty, openOrder, PeriodPick, saveFile, Sure, useAct, type MoneyKit } from './moneyParts';
import { IconButton, Kbd, Pick, useEsc, useKeys, usePoll } from './parts';

const REFUND = (r: PayoutDay['refunds'][number]): string => `Qaytariş ${r.orderCode}`;

/** Taking a mark back: the row stays in the history with the reason. */
function Undo({ k, path, name, after }: { k: MoneyKit; path: string; name: string; after: () => Promise<void> }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const act = useAct(k, after);
  useEsc(k.on && open, () => { setOpen(false); return true; });
  if (!open) return <><p className="hintline">Adaşib belgilangan bölsa, sababini yozib qaytarasiz. Yozuv tarixda qoladi.</p><button type="button" className="btn wide reddish" onClick={() => setOpen(true)}>Belgini bekor qiliş</button></>;
  return (
    <div className="ask"><b>Belgini bekor qiliş</b><p>Kun yana „Siz ötkazasiz“ röyxatiga qaytadi. Pulga heç narsa bölmaydi.</p>
      <textarea autoFocus rows={2} maxLength={300} aria-label="Sabab" placeholder="Sababini yozing (kamida 10 belgi)" value={note} disabled={act.busy} onChange={e => setNote(e.target.value)} />
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="row"><button type="button" className="btn danger grow" disabled={act.busy || !noteOk(note)} onClick={() => void act.run(`${path}/unpaid`, { note: note.trim() }, () => { setOpen(false); k.say(`${name}: ötkazma belgisi bekor qilindi`); })}>{act.busy ? 'Kuting…' : 'Ha, bekor qilaman'}</button>
        <button type="button" className="btn" disabled={act.busy} onClick={() => setOpen(false)}>Orqaga</button></div></div>
  );
}

/** The card the administrator transfers to. Customers never see it. */
function PayCard({ k, row, after }: { k: MoneyKit; row: Pick<PayoutRow, 'restaurantId' | 'name' | 'payoutCard' | 'cardsLast4'>; after: () => Promise<void> }): JSX.Element {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState('');
  const act = useAct(k, after);
  useEsc(k.on && edit, () => { setEdit(false); return true; });
  if (row.payoutCard && !edit) return <CopyBox k={k} label={/^9860/.test(row.payoutCard) ? 'Humo karta' : 'Karta'} value={groupCard(row.payoutCard)} copy={row.payoutCard}><button type="button" className="link" onClick={() => { setValue(''); setEdit(true); }}>Almaştiriş</button></CopyBox>;
  return (
    <div className="copybox type"><label className="what"><span>Pul qaysi kartaga ötkaziladi?</span>
      <input inputMode="numeric" placeholder="16 raqam" aria-label="Restoran kartasi" autoFocus={edit} value={groupCard(value)} onChange={e => setValue(digits(e.target.value, 16))} /></label>
      <button type="button" className="btn" disabled={value.length !== 16 || act.busy} onClick={() => void act.run(`/payout-cards/${encodeURIComponent(row.restaurantId)}`, { number: value }, () => { setEdit(false); k.say(`${row.name}: ötkazma kartasi saqlandi`); })}>{act.busy ? 'Kuting…' : 'Saqlaş'}</button>
      {row.payoutCard && <button type="button" className="btn" onClick={() => setEdit(false)}>Orqaga</button>}
      <small>{act.error ? <b className="bad" role="alert">{act.error}</b> : `Raqamni restoran bilan soliştiring, mijozlarga körinmaydi.${row.cardsLast4.length ? ` Restoranning öz kartasi: ${row.cardsLast4.map(x => `***${x}`).join(', ')}` : ''}`}</small></div>
  );
}

/** One restaurant's day in the queue: what to send, where, for which orders, and the mark. */
export function PayDetail({ k, date, row, onDone }: { k: MoneyKit; date: string; row: PayoutRow; onDone: () => void }): JSX.Element {
  const path = `/payouts/${date}/${encodeURIComponent(row.restaurantId)}`;
  const d = usePoll<PayoutDay>(p => k.store.api.get(p), path, 0, k.on);
  const act = useAct(k, d.reload);
  // The list is asked every minute; when its sum moves, the orders behind it are asked again.
  const seen = useRef(row.payableSom);
  useEffect(() => { if (seen.current !== row.payableSom) { seen.current = row.payableSom; void d.reload(); } }, [row.payableSom]); // eslint-disable-line react-hooks/exhaustive-deps
  const x = d.data ?? { ...row, orders: [], refunds: [] };
  const day = dayName(date), changed = x.paid !== null && x.paid.amountSom !== x.payableSom;
  return (
    <section className="card task-card" aria-label={`${row.name}, ${day}`}>
      <header><span className="what"><h2>{row.name}</h2><span>{date === dayKey() ? 'Bugun, kun hali tugamagan' : `${day} uçun ötkazma`}, {row.orders} ta buyurtma</span></span>
        {row.phone && <button type="button" className="btn" onClick={() => k.onCall({ name: row.name, phone: row.phone! })}><Icon n="phone" s={17} />Restoran</button>}</header>
      {changed ? <div className="note"><b>Ötkazmadan keyin summa özgargan: {paidDifference(x.paid!.amountSom, x.payableSom)}</b>{som(x.paid!.amountSom)} ötkazilgan ({stamp(x.paid!.at)}), endi {som(x.payableSom)} çiqyapti. Farqini restoran bilan hal qiling, keyin belgini bekor qilib, qayta belgilang.</div>
        : row.withOpenTicket > 0 && <div className="note"><b>{row.withOpenTicket} ta buyurtmada oçiq murojaat bor</b>Avval uni tekşiring: pul qaytarilsa, summa özgaradi.</div>}
      <div className="pair"><CopyBox k={k} label="Summa" value={som(x.payableSom)} copy={String(x.payableSom)} /><PayCard k={k} row={x} after={d.reload} /></div>
      <div className="grid dayorders" role="table" aria-label="Buyurtmalar">
        <div className="tr head" role="row">{['Buyurtma', 'Yetkazilgan', 'Mijoz töladi', 'DS uluşi', 'Restoranga'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">
          {x.orders.map(o => <div key={o.code} className="tr" role="row" tabIndex={0} onClick={() => void openOrder(k, o.code)} onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); void openOrder(k, o.code); } }}><b role="cell">{o.code}{o.openTicket && <span className="chip warnc">murojaat</span>}</b><span role="cell">{clock(o.at)}</span><span role="cell">{num(o.collectedSom)}</span><span role="cell">{num(o.commissionSom)}</span><b role="cell">{num(o.collectedSom - o.commissionSom)}</b></div>)}
          {x.refunds.map(r => <div key={r.number} className="tr" role="row"><b role="cell">{REFUND(r)}</b><span role="cell">{clock(r.at)}</span><span role="cell" /><span role="cell" /><b role="cell" className="bad">{num(-r.amountSom)}</b></div>)}
          {!x.orders.length && <Empty error={d.error} wait={!d.data} title="Buyurtma yöq" text="" />}
        </div>
      </div>
      <span className="gap" />
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      {changed ? <Undo k={k} path={path} name={row.name} after={d.reload} /> : <>
        <p className="hintline">Avval bank ilovasida ötkazing, keyin belgilang. Ilova özi pul ötkazmaydi.</p>
        <Sure hot on={k.on} busy={act.busy} disabled={x.payableSom <= 0 || x.paid !== null} text="Ötkazdim" warn={date === dayKey() ? 'Kun hali tugamagan: yana buyurtma yetkazilsa, summa ösadi va farqini alohida ötkazasiz.' : undefined} sure={`Ha, ${som(x.payableSom)} ötkazdim`} onGo={() => void act.run<{ amountSom: number }>(`${path}/paid`, { expectedSom: x.payableSom }, r => { k.say(`${row.name}: ${som(r.amountSom)} ötkazilgan deb belgilandi`); onDone(); }, { CHANGED: 'Summa hozirgina özgardi: yangi buyurtma yoki qaytariş qöşildi. Heç narsa belgilanmadi, yangi summani köring.' })} /></>}
    </section>
  );
}

const STATES: Array<[PaidState | 'ALL', string]> = [['ALL', 'Hammasi'], ['WAITING', 'Kutyapti'], ['PAID', 'Ötkazilgan'], ['CHANGED', 'Summa özgargan']];
const TONE: Record<PaidState, string> = { WAITING: 'warnc', PAID: 'ok', CHANGED: 'bad', NONE: '' };

function DayCard({ k, date, row, after }: { k: MoneyKit; date: string; row: PayoutRow; after: () => Promise<void> }): JSX.Element {
  const path = `/payouts/${date}/${encodeURIComponent(row.restaurantId)}`;
  const d = usePoll<PayoutDay>(p => k.store.api.get(p), path, 0, k.on);
  const x = d.data ?? { ...row, orders: [], refunds: [] };
  const again = async (): Promise<void> => { await Promise.all([d.reload(), after()]); };
  return (
    <aside className="card" aria-label={`${row.name}, ${dayName(date)}`}>
      <header><h2>{row.name}, {dayName(date)}</h2>{row.phone && <IconButton n="phone" label={`Qönğiroq uçun QR kod: ${phoneText(row.phone)}`} className="btn" onClick={() => k.onCall({ name: row.name, phone: row.phone! })} />}</header>
      <div className="scroll">
        <div className="fact"><span>Mijozlar töladi</span><b>{som(x.collectedSom)}</b></div><div className="fact"><span>DS uluşi</span><b>{som(-x.commissionSom)}</b></div>
        {x.refundsSom > 0 && <div className="fact"><span>Qaytariş</span><b>{som(-x.refundsSom)}</b></div>}
        <div className="fact total"><span>Restoranga</span><b>{som(x.payableSom)}</b></div><hr />
        {x.orders.map(o => <button key={o.code} type="button" className="fact press" onClick={() => void openOrder(k, o.code)}><span>{o.code}, {clock(o.at)}</span><b>{num(o.collectedSom - o.commissionSom)}</b></button>)}
        {x.refunds.map(r => <div key={r.number} className="fact"><span>{REFUND(r)}</span><b>{num(-r.amountSom)}</b></div>)}
        {!d.data && <p className="hintline">{d.error ?? 'Yuklanmoqda…'}</p>}<hr />
        <div className="fact"><span>Karta</span><b>{x.payoutCard ? groupCard(x.payoutCard) : 'kiritilmagan'}</b></div>
        {x.paid && <><div className="fact"><span>Ötkazilgan</span><b>{som(x.paid.amountSom)}</b></div><div className="fact"><span>Qaçon</span><b>{dayOf(x.paid.at)}, {clock(x.paid.at)}</b></div>{x.paid.byName && <div className="fact"><span>Kim belgiladi</span><b>{x.paid.byName}</b></div>}</>}
        {x.paid && x.paid.amountSom !== x.payableSom && <div className="note"><b>{paidDifference(x.paid.amountSom, x.payableSom)}</b>Ötkazmadan keyin qaytariş yoki buyurtma qöşilgan.</div>}
      </div>
      {x.paid ? <Undo k={k} path={path} name={row.name} after={again} /> : x.payableSom > 0 && <p className="hintline">Hali ötkazilmagan. Belgilaş „Navbat“ bölimida.</p>}
    </aside>
  );
}

export function PayHistory({ k, s }: { k: MoneyKit; s: State }): JSX.Element {
  const [p, setP] = useState<Period>(() => periodOf('WEEK'));
  const [shop, setShop] = useState('');
  const [state, setState] = useState<PaidState | 'ALL'>('ALL');
  const [sel, setSel] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null), filter = useRef<HTMLDivElement>(null);
  const q = usePoll<Payouts>(x => k.store.api.get(x), `/payouts?from=${p.from}&to=${p.to}`, 60_000, k.on);
  const all = [...(q.data?.days ?? [])].sort((a, b) => b.date.localeCompare(a.date)).flatMap(d => d.restaurants.map(row => ({ date: d.date, row, state: paidState(row), key: `${d.date}:${row.restaurantId}` }))).filter(x => !shop || x.row.restaurantId === shop);
  const rows = state === 'ALL' ? all : all.filter(x => x.state === state);
  const now = rows.find(x => x.key === sel) ?? null;
  const sum = rows.reduce((n, x) => n + x.row.payableSom, 0), sent = rows.reduce((n, x) => n + (x.row.paid?.amountSom ?? 0), 0);
  useKeys(k.on, (e, typing) => {
    if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
      e.preventDefault();
      const i = rows.findIndex(x => x.key === sel), next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
      setSel(next.key); body.current?.querySelector(`[data-key="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const x = stepPeriod(p, e.key === 'ArrowLeft' ? -1 : 1); if (x) setP(x); }
    else if (e.code === 'KeyF') { e.preventDefault(); filter.current?.querySelector('select')?.focus(); }
  });
  const shops = s.restaurants.map(r => [r.id, r.name] as const).sort((a, b) => a[1].localeCompare(b[1]));
  return <>
    {k.bar(<button type="button" className="btn small" disabled={!rows.length} onClick={() => void saveFile(k, `DS-otkazmalar-${p.from}-${p.to}.csv`, payoutsCsv(rows))}><Icon n="file" s={18} />Excel</button>)}
    <div className="bar" ref={filter}><PeriodPick p={p} onPick={setP} /><Pick label="Restoran" value={shop} list={[['', 'hammasi'], ...shops]} onPick={setShop} />
      <div className="tabs2" role="tablist" aria-label="Holat">{STATES.map(([v, t]) => { const n = v === 'ALL' ? 0 : all.filter(x => x.state === v).length; return (v !== 'CHANGED' || n > 0 || state === v) && <button key={v} type="button" role="tab" aria-selected={state === v} onClick={() => setState(v)}>{t}{n > 0 && ` ${n}`}</button>; })}</div></div>
    <div className="split">
      <div className="grid pays" role="table" aria-label="Ötkazmalar">
        <div className="tr head" role="row">{['Kun', 'Restoran', 'Buyurtma', 'Summa, söm', 'Holat', 'Kim ötkazdi'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll" ref={body}>
          {rows.map(x => <div key={x.key} className="tr" role="row" data-key={x.key} aria-selected={x.key === sel} onClick={() => setSel(x.key)}><span role="cell">{dayShort(x.date)}</span><b role="cell" title={x.row.name}>{x.row.name}</b><span role="cell">{x.row.orders} ta</span><b role="cell">{num(x.row.payableSom)}</b><span role="cell"><span className={`chip ${TONE[x.state]}`}>{PAID_TEXT[x.state]}</span></span><span role="cell">{x.row.paid ? [x.row.paid.byName, clock(x.row.paid.at)].filter(Boolean).join(', ') : ''}</span></div>)}
          {!rows.length && <Empty error={q.error} wait={!q.data} title="Bu davrda ötkazma yöq" text="Davrni yoki filtrni özgartiring." />}
        </div>
        {rows.length > 0 && <div className="tr foot" role="row"><b>Jami</b><span /><b>{rows.reduce((n, x) => n + x.row.orders, 0)} ta</b><b>{num(sum)}</b><b className="two">{som(sent)} ötkazilgan</b></div>}
      </div>
      {now ? <DayCard key={now.key} k={k} date={now.date} row={now.row} after={q.reload} /> : <aside className="card"><p className="empty mid"><b>Qatorni tanlang</b>Summa qaysi buyurtmalardan yiğilgani şu yerda çiqadi.</p></aside>}
    </div>
    <footer className="keys"><Kbd>↑↓</Kbd> qator <Kbd>←→</Kbd> davr <Kbd>F</Kbd> filtr<span className="gap" />{q.error && q.data ? q.error : `${periodText(p)}: platforma kartasiga tuşgan pul`}</footer>
  </>;
}
