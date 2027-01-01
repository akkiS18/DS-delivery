import { useState, type ReactNode } from 'react';
import { num, som } from '../core/format';
import { periodOf, periodText, stepPeriod, type Period } from '../core/period';
import { compact, countDelta, MODE, niceTop, pctDelta, reportCsv, reportPath, revenueBars, shopSide, workHours, type Bar, type Delta, type Report } from '../core/report';
import type { State, Store } from '../core/store';
import { Icon } from './icons';
import { Empty, PeriodPick, saveFile } from './moneyParts';
import { Kbd, Pick, useKeys, usePoll } from './parts';

const Fig = ({ label, value, unit, delta, hint }: { label: string; value: string; unit: string; delta: Delta | null; hint?: string }): JSX.Element => (
  <div className="tile fig"><span>{label}</span><strong>{value}<em>{unit}</em></strong><small className={delta?.tone}>{delta?.text ?? hint ?? '\u00a0'}</small></div>
);

/** Thin columns from one line. The value is read by pointing at a column; the numbers themselves are in the Excel file. */
function Columns({ bars, unit, small = false, label }: { bars: Bar[]; unit: (b: Bar) => string; small?: boolean; label: string }): JSX.Element {
  const [at, setAt] = useState<number | null>(null);
  const top = niceTop(Math.max(0, ...bars.map(b => b.value)));
  const every = Math.ceil(bars.length / (small ? 8 : 16));
  const b = at === null ? null : bars[at];
  return (
    <div className="plot" data-small={small} role="img" aria-label={`${label}: ${bars.filter(x => x.value > 0).map(x => `${x.name} ${unit(x)}`).join('; ') || 'malumot yöq'}`} onMouseLeave={() => setAt(null)}>
      <div className="axis"><span>{small ? num(top) : compact(top)}</span><span>{!small ? compact(top / 2) : top % 2 ? '' : num(top / 2)}</span><span>0</span></div>
      <div className="area"><i /><i />
        <div className="columns">{bars.map((x, i) => <span key={x.name} data-on={i === at} onMouseEnter={() => setAt(i)}><u style={{ height: `${(x.value / top) * 100}%` }} /></span>)}</div>
        {b && <div className="tip" style={{ left: `${((at! + 0.5) / bars.length) * 100}%` }} data-side={at! > bars.length * 0.75 ? 'left' : at! < bars.length * 0.25 ? 'right' : ''}><b>{unit(b)}</b>{b.name}{!small && `, ${b.count} ta`}</div>}
      </div>
      <div className="names">{bars.map((x, i) => <span key={x.name}>{i % every === 0 ? x.label : ''}</span>)}</div>
    </div>
  );
}

const Line = ({ label, value, share }: { label: string; value: ReactNode; share: number }): JSX.Element => <div className="share"><div className="fact"><span>{label}</span><b>{value}</b></div><i><u style={{ width: `${Math.round(share * 100)}%` }} /></i></div>;

type Extra = 'hours' | 'dishes' | 'ways' | 'people';
function More({ r }: { r: Report }): JSX.Element {
  const [tab, setTab] = useState<Extra>('hours');
  const modes = r.delivery.modes.filter(m => m.delivered > 0), most = Math.max(1, ...modes.map(m => m.delivered)), dish = Math.max(1, ...r.topDishes.map(d => d.quantity));
  const c = r.customers;
  return (
    <div className="card">
      <div className="tabs2" role="tablist" aria-label="Qöşimça">{([['hours', 'Soatlar'], ['dishes', 'Taomlar'], ['ways', 'Yetkaziş'], ['people', 'Mijozlar']] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'hours' ? <><h2>Qaysi soatda buyurtma köp</h2><Columns small label="Soatlar böyiça buyurtma" bars={workHours(r).map(h => ({ label: String(h.hour), name: `${h.hour}:00–${h.hour + 1}:00`, value: h.total, count: h.total }))} unit={b => `${b.value} ta`} /></>
        : <div className="scroll">
          {tab === 'dishes' && r.topDishes.map(d => <Line key={`${d.restaurantName}|${d.name}`} label={`${d.name}, ${d.restaurantName}`} value={`${num(d.quantity)} ta`} share={d.quantity / dish} />)}
          {tab === 'dishes' && !r.topDishes.length && <p className="hintline">Bu davrda sotilgan taom yöq.</p>}
          {tab === 'ways' && <>{modes.map(m => <Line key={m.mode} label={MODE[m.mode] ?? m.mode} value={`${m.delivered} ta${m.avgMinutes === null ? '' : `, ${m.avgMinutes} daq`}`} share={m.delivered / most} />)}<hr />
            <div className="fact"><span>Kartadan</span><b>{r.summary.cardOrders} ta, {som(r.summary.cardSom)}</b></div><div className="fact"><span>Naqd</span><b>{r.summary.cashOrders} ta, {som(r.summary.cashSom)}</b></div></>}
          {tab === 'people' && <><div className="fact"><span>Buyurtma bergan mijoz</span><b>{num(c.unique)} ta</b></div><Line label="Birinçi marta" value={`${num(c.newCount)} ta`} share={c.unique ? c.newCount / c.unique : 0} /><Line label="Qaytib kelgan" value={`${num(c.returningCount)} ta`} share={c.unique ? c.returningCount / c.unique : 0} /></>}
        </div>}
    </div>
  );
}

export function Reports({ store, s, on, say }: { store: Store; s: State; on: boolean; say: (t: string) => void }): JSX.Element {
  const [p, setP] = useState<Period>(() => periodOf('MONTH'));
  const [shop, setShop] = useState('');
  const q = usePoll<Report>(x => store.api.get(x), reportPath(p, shop), 120_000, on);
  useKeys(on, (e, typing) => {
    if (typing || e.ctrlKey || e.altKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const x = stepPeriod(p, e.key === 'ArrowLeft' ? -1 : 1); if (x) setP(x);
  });
  const shops = s.restaurants.map(r => [r.id, r.name] as const).sort((a, b) => a[1].localeCompare(b[1]));
  const r = q.data, c = r?.compare ?? null, m = r?.summary;
  const chart = r ? revenueBars(r) : null, reasons = r?.cancelReasons.slice(0, 6) ?? [], others = (r?.cancelReasons ?? []).slice(6).reduce((n, x) => n + x.count, 0), worst = Math.max(1, ...reasons.map(x => x.count), others);
  const share = m && m.total ? Math.round((m.cancelled / m.total) * 100) : 0;
  return (
    <section className="page table report" hidden={!on} aria-label="Hisobot">
      <header className="bar"><h1>Hisobot</h1><PeriodPick p={p} onPick={setP} all /><Pick label="Restoran" value={shop} list={[['', 'hammasi'], ...shops]} onPick={setShop} />
        {r?.previousRange && c && <span className="hintline">{periodText(r.previousRange)} bilan soliştirilgan</span>}
        {q.error && r && <span className="hintline bad">{q.error}</span>}
        <span className="gap" /><button type="button" className="btn small" disabled={!m?.total} onClick={() => void saveFile({ store, say }, `DS-hisobot-${p.span === 'ALL' ? 'hammasi' : `${p.from}-${p.to}`}.csv`, reportCsv(r!, p, shops.find(x => x[0] === shop)?.[1] ?? 'hammasi'))}><Icon n="file" s={18} />Excel</button></header>
      {!r || !m || !chart ? <div className="card fill"><Empty error={q.error} wait={!q.error} title="" text="" /></div> : <>
        <div className="tiles six">
          <Fig label="Yetkazilgan" value={num(m.delivered)} unit="ta" delta={pctDelta(c?.deliveredPct)} hint={`jami ${num(m.total)} ta`} />
          <Fig label="Aylanma" value={num(m.revenueSom)} unit="söm" delta={pctDelta(c?.revenuePct)} />
          <Fig label="DS uluşi" value={num(m.dsShareSom)} unit="söm" delta={pctDelta(c?.dsSharePct)} />
          <Fig label="Örtaça çek" value={num(m.avgCheckSom)} unit="söm" delta={pctDelta(c?.avgCheckPct)} />
          <Fig label="Bekor" value={num(m.cancelled)} unit={m.total ? `ta, ${share}%` : 'ta'} delta={c && c.prevDelivered + (c.prevCancelled ?? 0) > 0 ? countDelta(m.cancelled, c.prevCancelled, 'ta', 'köp', 'kam', true) : null} />
          <Fig label="Yetkaziş vaqti" value={r.delivery.avgDeliveryMinutes === null ? '—' : num(r.delivery.avgDeliveryMinutes)} unit={r.delivery.avgDeliveryMinutes === null ? '' : 'daq'} delta={c ? countDelta(r.delivery.avgDeliveryMinutes, c.prevAvgDeliveryMinutes, 'daq', 'sekin', 'tez', true) : null} />
        </div>
        <div className="charts">
          <div className="card"><h2>{chart.title}</h2>{m.revenueSom > 0 ? <Columns label={chart.title} bars={chart.bars} unit={b => som(b.value)} /> : <p className="empty mid"><b>Bu davrda yetkazilgan buyurtma yöq</b>Davrni yoki restoranni özgartiring.</p>}</div>
          <div className="card"><h2>Nega bekor böldi</h2><div className="scroll">
            {reasons.map(x => <Line key={x.key} label={x.label} value={x.count} share={x.count / worst} />)}{others > 0 && <Line label="Boşqa sabablar" value={others} share={others / worst} />}
            {!reasons.length && <p className="hintline">Bekor qilingan buyurtma yöq.</p>}
            {shopSide(r) > 0 && <p className="hintline">{m.cancelled} tadan {shopSide(r)} tasi restoran sababli.</p>}</div></div>
          <div className="grid perf" role="table" aria-label="Restoranlar">
            <div className="tr head" role="row">{['Restoran', 'Yetkazilgan', 'Aylanma, söm', 'Bekor', 'Tayyorlaş', 'Baho'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
            <div className="scroll">{r.restaurants.map(x => <div key={x.restaurantId} className="tr" role="row" title={shop ? 'Hamma restoranlar' : 'Faqat şu restoran'} onClick={() => setShop(shop ? '' : x.restaurantId)}><b role="cell">{x.name}</b><span role="cell">{x.delivered}</span><b role="cell">{num(x.revenueSom)}</b><span role="cell">{x.cancelled || ''}</span><span role="cell">{x.avgPrepMinutes === null ? '' : `${x.avgPrepMinutes} daq`}</span><span role="cell">{x.avgStars != null && <span className="star"><Icon n="star" s={15} />{x.avgStars.toFixed(1).replace('.', ',')}</span>}</span></div>)}
              {!r.restaurants.length && <Empty error={null} wait={false} title="Buyurtma yöq" text="" />}</div></div>
          <More r={r} />
        </div></>}
      <footer className="keys"><Kbd>←→</Kbd> davr<span className="gap" />Aylanma va uluşga faqat yetkazilgan buyurtmalar kiradi</footer>
    </section>
  );
}
