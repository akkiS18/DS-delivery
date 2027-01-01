import { useRef, useState } from 'react';
import { failText } from '../core/errors';
import { clock, dayOf, num, phoneShort, som } from '../core/format';
import { accountOf, couriersCsv, digits, groupCard, lineText, moveOk, type AccountLine, type CardFull, type CardRow, type CourierMoney, type Pool } from '../core/money';
import { Icon } from './icons';
import { CopyBox, Empty, openOrder, saveFile, Sure, Tile, useAct, type MoneyKit } from './moneyParts';
import { Avatar, IconButton, useEsc, useKeys, usePoll } from './parts';

/** Opening a waiting card shows its full number and is written down on the server, so it is asked only on a press. */
function Approve({ k, c }: { k: MoneyKit; c: CardRow }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [refuse, setRefuse] = useState(false);
  const d = usePoll<CardFull>(p => k.store.api.get(p), open ? `/cards/${encodeURIComponent(c.id)}` : null, 0, k.on);
  const act = useAct(k);
  useEsc(k.on && open, () => { if (refuse) setRefuse(false); else setOpen(false); return true; });
  const f = d.data;
  const decide = (decision: 'APPROVE' | 'REJECT'): void => void act.run<{ last4: string }>(`/cards/${encodeURIComponent(c.id)}/decision`, { decision }, r => k.say(decision === 'APPROVE' ? `***${r.last4} tasdiqlandi: mijozlar şu kartaga tölaydi` : `***${r.last4} rad etildi`));
  return (
    <div className="approve">
      <div className="row"><span className="mark"><Icon n="card" s={18} /></span><span className="what"><b>***{c.last4}, {c.platform ? 'DS kartasi' : c.restaurant}</b><span>{open ? 'Tasdiq kutmoqda' : c.platform ? 'Siz qöşgan karta' : 'Restoran yangi karta qöydi'}</span></span>
        {!open && <button type="button" className="btn small" onClick={() => setOpen(true)}>Tekşiriş</button>}</div>
      {open && (!f ? <p className="hintline">{d.error ?? 'Yuklanmoqda…'}</p> : <>
        {f.number && <CopyBox k={k} label="Karta raqami" value={groupCard(f.number)} copy={f.number} />}
        <div className="fact"><span>Egasi</span><b>{f.holderName ?? 'yozilmagan'}</b></div><div className="fact"><span>Qöşilgan</span><b>{dayOf(f.createdAt)}, {clock(f.createdAt)}</b></div>
        <p className="hintline warn">{c.platform ? 'Raqamni kartaning özi bilan soliştiring.' : 'Restoranga qönğiroq qilib, raqamni oğzaki soliştiring: begona karta bölsa, mijozlar puli öşa yerga ketadi.'}</p>
        {act.error && <div className="fail" role="alert">{act.error}</div>}
        {refuse ? <div className="row"><button type="button" className="btn danger grow" disabled={act.busy} onClick={() => decide('REJECT')}>{act.busy ? 'Kuting…' : 'Ha, rad etaman'}</button><button type="button" className="btn" onClick={() => setRefuse(false)}>Orqaga</button></div>
          : <><Sure on={k.on} busy={act.busy} text="Tasdiqlaş" sure="Ha, aniq tasdiqlayman" warn="Bundan keyin mijozlar şu kartaga tölaydi." onGo={() => decide('APPROVE')} />
            <div className="row">{c.restaurantPhone && <button type="button" className="btn grow" onClick={() => k.onCall({ name: c.restaurant, phone: c.restaurantPhone! })}><Icon n="phone" s={17} />Qönğiroq</button>}<button type="button" className="btn grow reddish" onClick={() => setRefuse(true)}>Rad etiş</button></div></>}</>)}
    </div>
  );
}

const STATUS = { PENDING: 'Tasdiq kutmoqda', ACTIVE: 'Faol', DISABLED: 'Öçirilgan', REJECTED: 'Rad etilgan' } as const;

function NewCard({ k, onClose, after }: { k: MoneyKit; onClose: () => void; after: () => Promise<void> }): JSX.Element {
  const [number, setNumber] = useState('');
  const [holder, setHolder] = useState('');
  const act = useAct(k, after);
  useEsc(k.on, () => { onClose(); return true; });
  return (
    <form className="ask" onSubmit={e => { e.preventDefault(); if (number.length === 16 && holder.trim().length >= 3) void act.run<{ last4: string }>('/pool/cards', { number, holderName: holder.trim() }, r => { onClose(); k.say(`***${r.last4} qöşildi. Endi uni tekşirib, tasdiqlang.`); }); }}>
      <b>DS kartasini qöşiş</b><p>Yangi karta avval tasdiq kutadi, tasdiqlaguningizça mijozlarga körinmaydi.</p>
      <input autoFocus inputMode="numeric" aria-label="Karta raqami" placeholder="16 raqam" value={groupCard(number)} onChange={e => setNumber(digits(e.target.value, 16))} />
      <input aria-label="Karta egasi" placeholder="Karta egasining ismi" maxLength={100} value={holder} onChange={e => setHolder(e.target.value)} />
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="row"><button type="submit" className="btn primary grow" disabled={act.busy || number.length !== 16 || holder.trim().length < 3}>{act.busy ? 'Kuting…' : 'Qöşiş'}</button><button type="button" className="btn" onClick={onClose}>Orqaga</button></div></form>
  );
}

export function CardsTab({ k, cards, error }: { k: MoneyKit; cards: CardRow[] | null; error: string | null }): JSX.Element {
  const pool = usePoll<Pool>(p => k.store.api.get(p), '/pool', 60_000, k.on);
  const [add, setAdd] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const act = useAct(k, pool.reload);
  useEsc(k.on && ask !== null, () => { setAsk(null); return true; });
  const p = pool.data, waiting = (cards ?? []).filter(c => c.status === 'PENDING');
  const own = new Map((cards ?? []).filter(c => !c.platform && c.status === 'ACTIVE').map(c => [c.restaurant, c.last4]));
  const target = p?.restaurants.find(r => r.slug === ask) ?? null;
  const turn = async (): Promise<void> => {
    if (!target) return;
    const on = !target.collectsToPlatform;
    await act.run<{ result: string }>('/pool/collect', { slug: target.slug, on }, r => { setAsk(null); k.say(r.result === 'MANUAL_MODE' ? failText({ status: 409, error: r.result, detail: null, retryAfterSeconds: null }) : `${target.name}: pul endi ${on ? 'DS kartasiga' : 'restoranning özi kartasiga'} tuşadi`); });
  };
  return <>
    {k.bar()}
    <div className="cardspage">
      <div className="card"><div className="scroll">
        {waiting.map(c => <Approve key={c.id} k={k} c={c} />)}
        <header><h2>DS kartalari</h2>{!add && <button type="button" className="btn small" onClick={() => setAdd(true)}><Icon n="plus" s={16} />Karta qöşiş</button>}</header>
        {add && <NewCard k={k} after={pool.reload} onClose={() => setAdd(false)} />}
        {p?.cards.map(c => <div key={c.id} className="meter" data-level={c.level}><div className="fact"><b>***{c.last4}{c.holderName ? `, ${c.holderName}` : ''}</b>{c.status === 'ACTIVE' ? <b>{num(c.turnoverSom)}{c.percent !== null && `, ${c.percent}%`}</b> : <span className="chip">{STATUS[c.status]}</span>}</div>
          {c.status === 'ACTIVE' && c.percent !== null && <div className="track" role="img" aria-label={`Çegaraning ${c.percent} foizi`}><i style={{ width: `${Math.min(100, c.percent)}%` }} /></div>}</div>)}
        {p && !p.cards.length && <p className="hintline">DS kartasi hali yöq.</p>}
        {!p && <p className="hintline">{pool.error ?? 'Yuklanmoqda…'}</p>}
        {p && p.capSom > 0 && <p className="hintline">Har bir karta uçun {p.days} kunda {som(p.capSom)} çegara. 90% dan oşganda yangi tölovlar boşqa kartaga ötadi.</p>}
        {error && !cards && <p className="fail">{error}</p>}
      </div></div>
      <div className="grid where" role="table" aria-label="Mijozning puli qayerga tuşadi">
        <div className="tr head" role="row"><span role="columnheader">Mijozning puli qayerga tuşadi</span><span role="columnheader">Hozir</span><span role="columnheader">DS kartasiga</span></div>
        <div className="scroll">
          {p?.restaurants.map(r => <div key={r.slug} className="whererow"><div className="tr" role="row"><b role="cell">{r.name}</b><span role="cell">{r.collectsToPlatform ? 'DS kartasi' : `Restoran kartasi${own.has(r.name) ? ` ***${own.get(r.name)}` : ''}`}</span><span role="cell"><input type="checkbox" role="switch" aria-label={`${r.name}: DS kartasiga`} checked={r.collectsToPlatform} onChange={() => { act.clear(); setAsk(r.slug); }} /></span></div>
            {ask === r.slug && <div className="ask"><b>{r.name}: {r.collectsToPlatform ? 'pul restoranning özi kartasiga tuşsinmi?' : 'pul DS kartasiga tuşsinmi?'}</b><p>{r.collectsToPlatform ? 'Yangi buyurtmalarda mijoz restoran kartasiga tölaydi, komissiyani keyin restorandan olasiz.' : 'Yangi buyurtmalarda mijoz DS kartasiga tölaydi, siz restoranga har kuni ötkazasiz.'}</p>
              {act.error && <div className="fail" role="alert">{act.error}</div>}
              <div className="row"><button type="button" className="btn primary" disabled={act.busy} onClick={() => void turn()}>{act.busy ? 'Kuting…' : r.collectsToPlatform ? 'Ha, restoran kartasiga' : 'Ha, DS kartasiga'}</button><button type="button" className="btn" disabled={act.busy} onClick={() => setAsk(null)}>Orqaga</button></div></div>}</div>)}
          {!p && <Empty error={pool.error} wait title="" text="" />}
        </div>
      </div>
    </div>
  </>;
}

type Row = CourierMoney['couriers'][number];
type Fallback = CourierMoney['taxiFallbacks'][number];
const QUICK = [20_000, 50_000, 100_000];

function CourierCard({ k, c, after }: { k: MoneyKit; c: Row; after: () => Promise<void> }): JSX.Element {
  const d = usePoll<{ balanceSom: number; entries: AccountLine[] }>(p => k.store.api.get(p), `/courier-money/${encodeURIComponent(c.id)}/account`, 0, k.on);
  const balance = d.data?.balanceSom ?? accountOf(c.balance);
  const [topUp, setTopUp] = useState(true);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  /** One question = one number: pressing again after no answer never writes the money twice. */
  const id = useRef(crypto.randomUUID());
  const act = useAct(k, async () => { await Promise.all([d.reload(), after()]); });
  const n = Number(amount || 0), good = moveOk(n, topUp, balance);
  const fresh = (): void => { id.current = crypto.randomUUID(); act.clear(); };
  const choose = (t: boolean): void => { if (t === topUp) return; setTopUp(t); setAmount(t ? '' : balance > 0 ? String(balance) : ''); fresh(); };
  const go = (): void => void act.run<{ amountSom: number; balanceAfter: Row['balance'] }>(`/courier-money/${encodeURIComponent(c.id)}/${topUp ? 'topup' : 'withdraw'}`, { amountSom: n, requestId: id.current, ...(note.trim() ? { note: note.trim() } : {}) },
    r => { k.say(`${c.name}: ${som(r.amountSom)} ${topUp ? 'olindi' : 'berildi'}. Hisobida ${som(accountOf(r.balanceAfter))}`); setAmount(''); setNote(''); setTopUp(true); fresh(); });
  return (
    <aside className="card" aria-label={`Kuryer: ${c.name}`}>
      <header><Avatar name={c.name} s={40} /><span className="what"><b>{c.name}</b><span>Hisobida {som(balance)}</span></span><IconButton n="phone" label="Qönğiroq uçun QR kod" className="btn" onClick={() => k.onCall({ name: c.name, phone: c.phone })} /></header>
      <div className="cards2" role="radiogroup" aria-label="Amal"><button type="button" role="radio" aria-checked={topUp} disabled={act.busy} onClick={() => choose(true)}><b>Pulni oldim</b><span>Kuryer sizga berdi</span></button><button type="button" role="radio" aria-checked={!topUp} disabled={act.busy || balance <= 0} onClick={() => choose(false)}><b>Pul berdim</b><span>{balance > 0 ? 'Siz kuryerga' : 'Hisobida pul yöq'}</span></button></div>
      <input inputMode="numeric" aria-label="Summa" placeholder="Summa, söm" disabled={act.busy} value={amount ? num(Number(amount)) : ''} onChange={e => { setAmount(digits(e.target.value, 8)); fresh(); }} />
      <div className="chips">{[...(topUp ? (balance < 0 ? [-balance] : []) : [balance]), ...QUICK].filter((x, i, a) => a.indexOf(x) === i && moveOk(x, topUp, balance)).slice(0, 4).map(x => <button key={x} type="button" disabled={act.busy} aria-checked={n === x} role="radio" onClick={() => { setAmount(String(x)); fresh(); }}>{num(x)}</button>)}</div>
      <input aria-label="Izoh" placeholder="Izoh (şart emas)" maxLength={300} disabled={act.busy} value={note} onChange={e => { setNote(e.target.value); fresh(); }} />
      <p className="hintline">{n > 0 && !good ? <span className="bad">{topUp ? 'Bir martada köpi bilan 10 000 000 söm.' : `Hisobida ${som(balance)} bor, undan köp berib bölmaydi.`}</span> : n > 0 ? `Keyin hisobida ${som(topUp ? balance + n : balance - n)} böladi.` : topUp ? 'Pul qölingizga yoki kartangizga kelgandan keyin belgilang.' : 'Avval pulni bering, keyin belgilang. Ilova özi pul ötkazmaydi.'}</p>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <Sure hot on={k.on} busy={act.busy} disabled={!good} text={topUp ? 'Pulni oldim' : 'Pul berdim'} sure={`Ha, ${som(n)} ${topUp ? 'oldim' : 'berdim'}`} onGo={go} />
      <hr /><h3>Oxirgi harakatlar</h3>
      <div className="scroll">{(d.data?.entries ?? []).map(l => { const [a, b] = lineText(l); const inside = <><span className="what"><b>{a}</b><span>{[dayOf(l.at), clock(l.at), b].filter(Boolean).join(', ')}</span></span><b className={l.amountSom < 0 ? 'bad' : 'good'}>{l.amountSom > 0 ? '+' : ''}{num(l.amountSom)}</b></>;
        return l.orderCode ? <button key={l.id} type="button" className="move" onClick={() => void openOrder(k, l.orderCode!)}>{inside}</button> : <div key={l.id} className="move">{inside}</div>; })}
        {!d.data?.entries.length && <p className="hintline">{d.error ?? (d.data ? 'Hali harakat yöq.' : 'Yuklanmoqda…')}</p>}</div>
    </aside>
  );
}

/** The way was paid by card for a courier, then a taxi went: what the taxi really cost is written here. */
function TaxiCost({ k, f, after }: { k: MoneyKit; f: Fallback; after: () => Promise<void> }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const act = useAct(k, after);
  useEsc(k.on && open, () => { setOpen(false); return true; });
  const n = Number(amount || -1);
  return (
    <div className="taxirow"><button type="button" className="link" onClick={() => void openOrder(k, f.orderCode)}>{f.orderCode}</button><span className="what"><b>{f.restaurantName}</b><span>{dayOf(f.createdAt)}, mijoz yöl uçun {som(f.customerPaidFeeSom)} tölagan</span></span>
      {f.actualTaxiSom !== null ? <span>taksiga {som(f.actualTaxiSom)}{f.dsLossSom ? `, DS farqi ${som(f.dsLossSom)}` : ''}</span> : open ? <form className="row" onSubmit={e => { e.preventDefault(); if (n >= 0 && n <= 1_000_000) void act.run(`/courier-taxi-fallbacks/${encodeURIComponent(f.id)}/settle`, { actualTaxiSom: n }, () => k.say(`${f.orderCode}: taksi xarajati saqlandi`)); }}>
        <input autoFocus inputMode="numeric" aria-label="Taksiga tölangan summa" placeholder="Taksiga tölandi" value={amount ? num(Number(amount)) : ''} onChange={e => setAmount(digits(e.target.value, 7))} /><button type="submit" className="btn primary" disabled={act.busy || n < 0 || n > 1_000_000}>{act.busy ? 'Kuting…' : `Ha, ${n > 0 ? num(n) : ''} töladim`}</button></form>
        : <button type="button" className="btn small" onClick={() => setOpen(true)}>Taksi summasi</button>}{act.error && <b className="bad" role="alert">{act.error}</b>}</div>
  );
}

export function CouriersTab({ k }: { k: MoneyKit }): JSX.Element {
  const q = usePoll<CourierMoney>(p => k.store.api.get(p), '/courier-money', 30_000, k.on);
  const [sel, setSel] = useState<string | null>(null);
  const rows = [...(q.data?.couriers ?? [])].filter(c => c.isActive || accountOf(c.balance) !== 0).sort((a, b) => accountOf(a.balance) - accountOf(b.balance) || a.name.localeCompare(b.name));
  const now = rows.find(c => c.id === sel) ?? rows[0] ?? null;
  const owe = rows.filter(c => accountOf(c.balance) < 0), give = rows.filter(c => accountOf(c.balance) > 0), taxi = q.data?.taxiFallbacks ?? [], open = taxi.filter(f => f.actualTaxiSom === null);
  const sum = (l: Row[]): number => Math.abs(l.reduce((n, c) => n + accountOf(c.balance), 0));
  useKeys(k.on, (e, typing) => {
    if (typing || !rows.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault(); setSel(rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(now!) + (e.key === 'ArrowDown' ? 1 : -1)))]!.id);
  });
  return <>
    {k.bar(<button type="button" className="btn small" disabled={!rows.length} onClick={() => void saveFile(k, 'DS-kuryerlar-puli.csv', couriersCsv(rows))}><Icon n="file" s={18} />Excel</button>)}
    <div className="tiles"><Tile label="Kuryerlar sizga beradi" value={som(sum(owe))} hint={owe.length ? `${owe.length} ta kuryer minusda` : 'minusda heç kim yöq'} /><Tile label="Siz kuryerlarga berasiz" value={som(sum(give))} hint={`${give.length} ta kuryer hisobida`} /><Tile label="Taksi summasi yozilmagan" value={`${open.length} ta`} hint={open.length ? som(open.reduce((n, f) => n + f.customerPaidFeeSom, 0)) : 'hammasi yozilgan'} /></div>
    <div className="split">
      <div className="stack">
        <div className="grid cour" role="table" aria-label="Kuryerlar">
          <div className="tr head" role="row">{['Kuryer', 'Telefon', 'Hisobida, söm', 'Bugun topgani', 'Holat'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
          <div className="scroll">{rows.map(c => { const b = accountOf(c.balance); return <div key={c.id} className="tr" role="row" aria-selected={c === now} onClick={() => setSel(c.id)}><b role="cell">{c.name}</b><span role="cell">{phoneShort(c.phone)}</span><b role="cell" className={b < 0 ? 'bad' : ''}>{num(b)}</b><span role="cell">{num(c.balance.earnedTodaySom)}</span><span role="cell">{!c.isActive ? <span className="chip">Işlamaydi</span> : b < 0 && <span className="chip bad">Minusda</span>}</span></div>; })}
            {!rows.length && <Empty error={q.error} wait={!q.data} title="Kuryer yöq" text="Kuryer qöşilsa, hisobi şu yerda çiqadi." />}</div></div>
        {taxi.length > 0 && <div className="card taxi"><h3>Kuryer örniga taksi ketgan buyurtmalar</h3><div className="scroll">{[...open, ...taxi.filter(f => f.actualTaxiSom !== null)].map(f => <TaxiCost key={f.id} k={k} f={f} after={q.reload} />)}</div></div>}
      </div>
      {now ? <CourierCard key={now.id} k={k} c={now} after={q.reload} /> : <aside className="card" />}
    </div>
    <footer className="keys">Har kuryerda bitta hisob: kartadan topgani qöşiladi, naqd olgani va DS uluşi ayiriladi<span className="gap" />{q.error && q.data ? q.error : ''}</footer>
  </>;
}
