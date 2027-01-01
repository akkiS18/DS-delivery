import { useEffect, useRef, useState } from 'react';
import type { Result } from '../core/api';
import { failText } from '../core/errors';
import { clock, dayKey, dayName, nearDay, num, shiftDay, tookMin } from '../core/format';
import { averages, historyCsv, historyPath, payName, stageName, wayName, type HistoryFilter } from '../core/history';
import type { State, Store } from '../core/store';
import type { History as Page, Order } from '../core/types';
import { Icon } from './icons';
import { IconButton, Kbd, Pick, useKeys } from './parts';

const STAGES = [['ALL', 'hammasi'], ['DELIVERED', 'yetkazilgan'], ['IN_PROGRESS', 'jarayonda'], ['CANCELLED', 'bekor']] as const;
const WAYS = [['ALL', 'hammasi'], ['COURIER', 'DS kuryer'], ['TAXI', 'taksi'], ['SELF', 'restoran özi'], ['PICKUP', 'olib ketgan']] as const;
const PAYS = [['ALL', 'hammasi'], ['CARD', 'karta'], ['CASH', 'naqd']] as const;
/** A day never has this many; it only stops a loop that would not end. */
const MAX_PAGES = 12;

const oneDay = (day: string): HistoryFilter => ({ from: day, to: day, restaurantId: '', stage: 'ALL', delivery: 'ALL', payment: 'ALL' });

export function History({ store, s, on, sel, onOpen, onFresh, say }: { store: Store; s: State; on: boolean; sel: string | null; onOpen: (o: Order) => void; onFresh: (o: Order) => void; say: (t: string) => void }): JSX.Element {
  const [f, setF] = useState<HistoryFilter>(() => oneDay(dayKey()));
  const [data, setData] = useState<{ key: string; rows: Order[]; sum: Page['summary'] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const asked = useRef(0);
  const dateInput = useRef<HTMLInputElement>(null), firstFilter = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const key = historyPath(f, 0);
  const today = dayKey();
  const put = (p: Partial<HistoryFilter>): void => setF(x => ({ ...x, ...p }));

  // The whole day, page by page: the totals and the file must not depend on how far somebody scrolled.
  const load = async (): Promise<void> => {
    const n = ++asked.current;
    const rows: Order[] = [];
    let sum: Page['summary'] | null = null, offset: number | null = 0;
    for (let i = 0; offset !== null && i < MAX_PAGES; i++) {
      const r: Result<Page> = await store.api.get<Page>(historyPath(f, offset));
      if (n !== asked.current) return;
      if (!r.ok) { setError(failText(r)); return; }
      const seen = new Set(rows.map(o => o.code)); // an order made meanwhile pushes the pages down by one
      rows.push(...r.data.list.filter(o => !seen.has(o.code)));
      sum = r.data.summary;
      offset = r.data.hasMore ? r.data.nextOffset : null;
    }
    setError(null);
    setData({ key, rows, sum: sum! });
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!on) return;
    void loadRef.current();
    const t = setInterval(() => void loadRef.current(), 20_000);
    return () => { asked.current++; clearInterval(t); };
  }, [on, key]);

  const now = data?.key === key ? data : null;
  const rows = now?.rows ?? [];
  useEffect(() => { const o = sel ? rows.find(x => x.code === sel) : null; if (o) onFresh(o); }, [now, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (d: number): void => { const day = shiftDay(f.from, d); if (day <= today) put({ from: day, to: day }); };
  const mark = sel ?? cursor;
  useKeys(on, (e, typing) => {
    if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return;
      e.preventDefault();
      const i = rows.findIndex(o => o.code === mark);
      const next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
      setCursor(next.code);
      body.current?.querySelector(`[data-code="${next.code}"]`)?.scrollIntoView({ block: 'nearest' });
      if (sel) onOpen(next);
    } else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { const o = rows.find(x => x.code === mark); if (o) onOpen(o); }
    else if (e.code === 'KeyF') { e.preventDefault(); firstFilter.current?.querySelector('select')?.focus(); }
  });

  const save = async (): Promise<void> => {
    const r = await store.host.save(`DS-buyurtmalar-${f.from}.csv`, historyCsv(rows));
    if (r !== 'cancelled') say(r === 'saved' ? `${rows.length} ta buyurtma faylga saqlandi` : 'Fayl saqlanmadi. Boşqa papkani tanlab köring.');
  };
  const avg = averages(rows);
  const shops = s.restaurants.map(r => [r.id, r.name] as const).sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <section className="page table" hidden={!on} data-panel={sel !== null} aria-label="Buyurtmalar tarixi">
      <header className="bar"><h1>Buyurtmalar</h1>
        <div className="day"><IconButton n="left" label="Oldingi kun" onClick={() => step(-1)} />
          <label onClick={() => dateInput.current?.showPicker?.()}><Icon n="calendar" s={17} /><b>{[nearDay(f.from), dayName(f.from)].filter(Boolean).join(', ')}</b>
            <input ref={dateInput} type="date" tabIndex={-1} aria-label="Kun" max={today} value={f.from} onChange={e => { if (e.target.value && e.target.value <= today) put({ from: e.target.value, to: e.target.value }); }} /></label>
          <button type="button" className="icon" aria-label="Keyingi kun" title="Keyingi kun" disabled={f.from >= today} onClick={() => step(1)}><Icon n="right" s={18} /></button></div>
        <div className="picks" ref={firstFilter}>
          <Pick label="Restoran" value={f.restaurantId} list={[['', 'hammasi'], ...shops]} onPick={restaurantId => put({ restaurantId })} />
          <Pick label="Holat" value={f.stage} list={STAGES} onPick={stage => put({ stage })} />
          <Pick label="Yetkaziş" value={f.delivery} list={WAYS} onPick={delivery => put({ delivery })} />
          <Pick label="Tölov" value={f.payment} list={PAYS} onPick={payment => put({ payment })} /></div>
        <span className="gap" /><button type="button" className="btn small" disabled={!rows.length} onClick={() => void save()}><Icon n="file" s={18} />Excel</button></header>
      <div className="grid hist" role="table" aria-label="Buyurtmalar">
        <div className="tr head" role="row">{['Vaqt', 'Kod', 'Restoran', 'Mijoz', 'Yetkaziş', 'Tölov', 'Davomi', 'Holat', 'Baho', 'Summa, söm'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll" ref={body}>
          {rows.map(o => { const took = tookMin(o.createdAt, o.delivery.deliveredAt); return (
            <div key={o.code} className="tr" role="row" data-code={o.code} aria-selected={o.code === mark} onClick={() => { setCursor(o.code); onOpen(o); }}>
              <span role="cell">{clock(o.createdAt)}</span><b role="cell">{o.code}</b><span role="cell" title={o.restaurantName}>{o.restaurantName}</span><span role="cell" title={o.customer.name ?? ''}>{o.customer.name ?? 'ismsiz'}</span><span role="cell">{wayName(o)}</span><span role="cell">{payName(o.paymentMethod)}</span>
              <span role="cell">{took === null ? '' : `${took} daq`}</span><span role="cell"><span className={`chip ${o.stage === 'DELIVERED' ? 'ok' : o.stage === 'IN_PROGRESS' ? 'run' : ''}`} title={o.closeReason ?? undefined}>{stageName(o)}</span></span>
              <span role="cell">{o.rating !== null && <span className="star"><Icon n="star" s={15} />{o.rating}</span>}</span><b role="cell">{num(o.totalSom)}</b>
            </div>); })}
          {!rows.length && <p className="empty mid">{error ?? (now ? <><b>Bu kunda bunday buyurtma yöq</b>Filtrni yoki kunni özgartiring.</> : 'Yuklanmoqda…')}</p>}
        </div>
        {now && rows.length > 0 && <div className="tr foot" role="row"><b>Jami</b><b>{now.sum.total} ta</b><span /><span /><span /><span /><b>{avg.minutes === null ? '' : `${Math.round(avg.minutes)} daq`}</b><b>{now.sum.delivered} yetkazildi</b><b>{avg.stars === null ? '' : avg.stars.toFixed(1).replace('.', ',')}</b><b>{num(now.sum.revenueSom)}</b></div>}
      </div>
      <footer className="keys"><Kbd>↑↓</Kbd> qator <Kbd>←→</Kbd> kun <Kbd>Enter</Kbd> buyurtmani oçiş <Kbd>F</Kbd> filtr<span className="gap" />{error && rows.length > 0 ? error : 'Jami summaga faqat yetkazilganlar kiradi'}</footer>
    </section>
  );
}
