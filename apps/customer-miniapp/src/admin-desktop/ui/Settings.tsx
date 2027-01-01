import { useEffect, useState } from 'react';
import { FEES, feeBody, feePick, rangeText, typedSom, within, type CourierSettings, type Platform } from '../core/control';
import { failText } from '../core/errors';
import { num, som } from '../core/format';
import type { State } from '../core/store';
import { Chips, Dialog, Field, Old, Switch, useAsk, useSend, type Kit } from './ctlParts';
import { Icon, type IconName } from './icons';
import { MapEditor } from './MapEditor';
import { useKeys, usePoll } from './parts';

export type SettingsTab = 'money' | 'courier' | 'zones' | 'notice' | 'pc';
const TABS: ReadonlyArray<readonly [SettingsTab, string, IconName]> = [['money', 'Tölov va narx', 'card'], ['courier', 'Kuryer va taksi', 'car'], ['zones', 'Zona va joylar', 'pin'], ['notice', 'Bildirişnoma', 'bell'], ['pc', 'Şu kompyuter', 'gear']];
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
const CASH_MAX = [10_000, 100_000_000] as const;

export function Settings(p: Kit & { s: State; target: { tab: SettingsTab; shop?: string; n: number } | null; onPrices: () => void }): JSX.Element {
  const [tab, setTab] = useState<SettingsTab>('money');
  const [shop, setShop] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => { if (p.target) { setTab(p.target.tab); setShop(p.target.shop ? { id: p.target.shop, n: p.target.n } : null); } }, [p.target]);
  useKeys(p.on && tab !== 'zones', (e, typing) => { const i = TABS.findIndex(t => t[0] === tab); if (typing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || (e.target instanceof HTMLElement && e.target.closest('[role=radiogroup]'))) return; const t = TABS[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (t && t[0] !== 'zones') { e.preventDefault(); setTab(t[0]); } });
  return (
    <section className="page sets" hidden={!p.on} aria-label="Sozlamalar" data-wide={tab === 'zones'}>
      {tab === 'zones' ? <MapEditor k={p} s={p.s} shop={shop} onBack={() => setTab('money')} /> : <>
        <div className="sidebar"><h1>Sozlamalar</h1>{TABS.map(([id, name, icon]) => <button key={id} type="button" aria-current={tab === id} onClick={() => { setShop(null); setTab(id); }}><Icon n={icon} s={19} />{name}</button>)}</div>
        <div className="scroll content">{tab === 'money' ? <Money k={p} /> : tab === 'courier' ? <Delivery k={p} onPrices={p.onPrices} /> : tab === 'notice' ? <Notice k={p} s={p.s} /> : <Computer k={p} s={p.s} />}</div></>}
    </section>
  );
}
const Line = ({ title, text, children }: { title: string; text: string; children?: React.ReactNode }): JSX.Element => <div className="line"><span><b>{title}</b><small>{text}</small></span>{children}</div>;

// ---------------------------------------------------------------- payments and the platform line
function Money({ k }: { k: Kit }): JSX.Element {
  const q = usePoll<Platform>(x => k.store.api.get(x), '/settings', 30_000, k.on);
  const a = useAsk(k, q.reload), d = q.data;
  if (!d) return <p className="empty">{q.error ?? 'Yuklanmoqda…'}</p>;
  const pay = d.payments;
  return <>
    <Old error={q.error} />
    <h2>Tölov</h2>
    <Line title="Karta orqali tölov" text={!pay.gateActive ? 'Bu test serveri: kalit faqat asosiy serverda işlaydi.' : pay.open ? 'Oçiq. Mijozlar haqiqiy pul tölaydi.' : 'Yopiq. Karta bilan yangi buyurtma olinmaydi.'}><Switch label="Karta orqali tölov" on={pay.open} disabled={!pay.gateActive || (!pay.open && pay.blockers.length > 0)} onFlip={open => a.ask(open
      ? { title: 'Karta tölovini oçasizmi?', text: 'Mijozlar şu daqiqadan haqiqiy pul tölay boşlaydi. Hamma administratorga Telegramda xabar boradi.', go: 'Ha, oçaman', danger: true, done: 'Karta tölovi oçildi', call: ['PUT', '/settings/payments', { open: true }] }
      : { title: 'Karta tölovini yopasizmi?', text: 'Karta bilan yangi buyurtma olinmaydi. Berilgan buyurtmalar tölovi davom etadi.', go: 'Ha, yopaman', danger: true, done: 'Karta tölovi yopildi', call: ['PUT', '/settings/payments', { open: false }] })} /></Line>
    {!pay.open && pay.blockers.length > 0 && <div className="note"><b>Hozir oçib bölmaydi</b>{pay.blockers.map(b => <span key={b} className="lineb">{b}</span>)}</div>}
    <Line title="Naqd tölov" text={d.cash.enabled ? 'Yoqilgan. Mijoz naqd tölaşni tanlay oladi.' : 'Öçirilgan. Yangi naqd buyurtma olinmaydi.'}><Switch label="Naqd tölov" on={d.cash.enabled} onFlip={on => a.ask({ title: on ? 'Naqd tölovni yoqasizmi?' : 'Naqd tölovni öçirasizmi?', text: on ? 'Mijoz naqd tölaşni tanlay oladi. Naqd buyurtmani restoran qabul qiladi.' : 'Yangi naqd buyurtma olinmaydi. Berilganlari davom etadi.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', danger: !on, done: on ? 'Naqd tölov yoqildi' : 'Naqd tölov öçirildi', call: ['PUT', '/settings/cash', { enabled: on }] })} /></Line>
    <CashMax key={d.cash.maxOrderSom} k={k} now={d.cash.maxOrderSom} reload={q.reload} />
    <Fee key={JSON.stringify(d.fee)} k={k} fee={d.fee} reload={q.reload} />
    {a.node}
  </>;
}

function CashMax({ k, now, reload }: { k: Kit; now: number; reload: () => Promise<void> }): JSX.Element {
  const [t, setT] = useState(num(now));
  const act = useSend(k.store, reload), n = typedSom(t), ok = within(n, CASH_MAX);
  return <div className="line"><span><b>Naqd buyurtma çegarasi</b><small>Bundan katta buyurtmani mijoz faqat karta bilan tölaydi.</small>{act.error && <small className="bad" role="alert">{act.error}</small>}</span>
    <form className="inline" onSubmit={e => { e.preventDefault(); if (ok && n !== now && !act.busy) void act.send('PUT', '/settings/cash-max', { maxOrderSom: n }, () => k.say(`Naqd çegarasi: ${som(n!)}`)); }}><Field label="Çegara" unit="söm" value={t} onChange={setT} max={13} error={ok ? null : rangeText(CASH_MAX)} /><button type="submit" className="btn" disabled={!ok || n === now || act.busy}>Saqlaş</button></form></div>;
}

function Fee({ k, fee, reload }: { k: Kit; fee: Platform['fee']; reload: () => Promise<void> }): JSX.Element {
  const [pick, setPick] = useState(feePick(fee));
  const [percent, setPercent] = useState(fee.percentBp ? String(fee.percentBp / 100).replace('.', ',') : '5');
  const [line, setLine] = useState(num(fee.lineSom ?? 5_000));
  const a = useAsk(k, reload), body = feeBody(pick, percent, line);
  const list = feePick(fee) === 'FLAT' ? [...FEES, ['FLAT', 'Eski tekis', 'Mijoz heç narsa körmaydi, restoran hisobiga 5 000 söm yoziladi.'] as const] : FEES;
  const changed = pick !== feePick(fee) || (pick === 'PERCENT' ? body?.percent !== fee.percentBp / 100 : pick === 'FREE' || pick === 'LINE' ? body?.lineSom !== fee.lineSom : false);
  return <>
    <h2>Platforma xizmati haqi</h2>
    <div className="cards2 fees" role="radiogroup" aria-label="Platforma xizmati haqi">{list.map(([id, name, text]) => <button key={id} type="button" role="radio" aria-checked={pick === id} onClick={() => setPick(id)}><b>{name}{feePick(fee) === id && <em>hozir şu</em>}</b><span>{text}</span></button>)}</div>
    <div className="row feerow">{pick === 'PERCENT' && <Field label="Foiz" unit="%" value={percent} onChange={setPercent} max={5} error={body ? null : '1 dan 25 gaça'} />}{(pick === 'FREE' || pick === 'LINE') && <Field label="Qatordagi summa" unit="söm" value={line} onChange={setLine} max={8} error={body ? null : '1 000 dan 50 000 gaça'} />}
      <span className="hintline">Faqat yangi buyurtmalarga ta’sir qiladi</span><span className="gap" /><button type="button" className="btn primary" disabled={!body || !changed} onClick={() => { const [, name, text] = list.find(x => x[0] === pick)!; a.ask({ title: `Platforma haqi: ${name}${body?.percent !== undefined ? `, ${percent.trim()} foiz` : body?.lineSom !== undefined ? `, ${som(body.lineSom)}` : ''}?`, text: `${text} Hamma restoranga va faqat yangi buyurtmalarga ta’sir qiladi.`, go: 'Ha, saqlaş', done: 'Platforma haqi saqlandi', call: ['PUT', '/settings/fee', body] }); }}>Saqlaş</button></div>
    {a.node}
  </>;
}

// ---------------------------------------------------------------- couriers and taxi
function Delivery({ k, onPrices }: { k: Kit; onPrices: () => void }): JSX.Element {
  const q = usePoll<{ settings: CourierSettings }>(x => k.store.api.get(x), '/courier-settings', 30_000, k.on), p = usePoll<Platform>(x => k.store.api.get(x), '/settings', 30_000, k.on);
  const act = useSend(k.store, q.reload), a = useAsk(k, async () => { await Promise.all([q.reload(), p.reload()]); });
  const [cards, setCards] = useState<string | null>(null), cardAct = useSend(k.store);
  const [sure, setSure] = useState(false);
  const d = q.data?.settings;
  if (!d) return <p className="empty">{q.error ?? 'Yuklanmoqda…'}</p>;
  return <>
    <Old error={q.error ?? p.error} />
    <h2>Kuryer</h2>
    <Line title="Kuryer rejimi" text={d.modeEnabled ? 'Yangi buyurtma avval DS kuryeriga taklif qilinadi.' : 'Öçiq: hamma buyurtma taksi orqali yetkaziladi.'}><Switch label="Kuryer rejimi" on={d.modeEnabled} onFlip={on => a.ask({ title: on ? 'Kuryer rejimini yoqasizmi?' : 'Kuryer rejimini öçirasizmi?', text: on ? 'Yangi buyurtmalar avval DS kuryeriga taklif qilinadi.' : 'Yangi buyurtmalar taksi orqali yetkaziladi. Yölda turgan kuryerlar işini tugatadi.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', danger: !on, done: on ? 'Kuryer rejimi yoqildi' : 'Kuryer rejimi öçirildi', call: ['PUT', '/courier-settings', { modeEnabled: on }] })} /></Line>
    <Line title="Taksi zaxira" text={d.taxiBackup ? 'Kuryer topilmasa, buyurtma taksiga ötadi.' : 'Kuryer topilmasa, özingiz hal qilasiz.'}><Switch label="Taksi zaxira" on={d.taxiBackup} disabled={act.busy} onFlip={on => void act.send('PUT', '/courier-settings', { taxiBackup: on }, () => k.say(on ? 'Taksi zaxira yoqildi' : 'Taksi zaxira öçirildi'))} /></Line>
    <Line title="Kuryerga taklif qaçon boradi" text={d.offerAt === 'ACCEPTED' ? 'Restoran buyurtmani qabul qilişi bilan.' : 'Restoran «Tayyor» bosganda.'}><Chips label="Taklif vaqti" list={[['ACCEPTED', 'Qabul qilinganda'], ['READY', 'Tayyor bölganda']]} value={d.offerAt} disabled={act.busy} onPick={v => { if (v !== d.offerAt) void act.send('PUT', '/courier-settings', { offerAt: v }, () => k.say('Saqlandi')); }} /></Line>
    <Line title="Narx, DS uluşi va naqd çegarasi" text="Km narxi, eng kam haq, kuryerdan olinadigan foiz."><button type="button" className="btn" onClick={onPrices}>Narxlarni oçiş</button></Line>
    {act.error && <div className="fail" role="alert">{act.error}</div>}
    <h2>Karta va taksi</h2>
    <Line title="Hamma restoranni DS kartasiga ötkaziş" text={cards ?? 'Mijoz puli DS kartasiga tuşadi, keyin restoranga siz ötkazasiz.'}><button type="button" className="btn" disabled={cardAct.busy} onClick={() => { cardAct.clear(); setSure(true); }}>Ötkaziş</button></Line>
    {sure && <Dialog title="Hamma restoran DS kartasiga ötsinmi?" text="Yangi buyurtmalarda mijoz puli DS kartasiga tuşadi, keyin restoranlarga siz ötkazasiz. Oçiq tölovi bor restoran hozir ötmaydi." go="Ha, hammasini ötkazaman" busy={cardAct.busy} error={cardAct.error} onClose={() => setSure(false)}
      onGo={() => void cardAct.send<{ switched: string[]; alreadyOn: number; skipped: string[] }>('POST', '/courier-settings/platform-cards', {}, r => { setSure(false); setCards([`Ötkazildi: ${r.switched.length ? r.switched.join(', ') : 'yöq'}`, `oldin ötgan: ${r.alreadyOn} ta`, r.skipped.length ? `ötmadi, oçiq tölovi bor: ${r.skipped.join(', ')}` : ''].filter(Boolean).join('. ')); })} />}
    {p.data && <Line title="Taksi qaçon çaqiriladi" text={p.data.taxiMode === 'READY' ? 'Restoran «Tayyor» bosganda. Haydovçi erta kelib kutmaydi.' : 'Taom tayyor bölişidan 4 daqiqa oldin, taxminiy vaqt böyiça. «Tayyor» bosilganda çaqirişga qaytiş tavsiya etiladi.'}>{p.data.taxiMode !== 'READY' && <button type="button" className="btn primary" onClick={() => a.ask({ title: 'Taksi «Tayyor» bosilganda çaqirilsinmi?', text: 'Yangi buyurtmalarda taksi restoran «Tayyor» bosgandan keyin çaqiriladi.', go: 'Ha, şunday bölsin', done: 'Taksi «Tayyor» bosilganda çaqiriladi', call: ['PUT', '/settings/taxi-mode', { mode: 'READY' }] })}>«Tayyor»da çaqiriş</button>}</Line>}
    {a.node}
  </>;
}

// ---------------------------------------------------------------- quiet hours and this computer
function Notice({ k, s }: { k: Kit; s: State }): JSX.Element {
  const now = s.attention?.quiet ?? null;
  const [from, setFrom] = useState(now?.from ?? '23:00');
  const [to, setTo] = useState(now?.to ?? '09:00');
  useEffect(() => { if (now) { setFrom(now.from); setTo(now.to); } }, [now?.from, now?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useSend(k.store, () => k.store.refresh()), ok = HOUR.test(from) && HOUR.test(to) && from !== to;
  const put = (body: object, t: string): void => void act.send('PUT', '/attention/quiet-hours', body, () => k.say(t));
  return <>
    <h2>Jim soatlar</h2>
    <Line title="Tunda jim tursin" text={now ? `${now.from} dan ${now.to} gaça faqat eng şoşilinç iş bildiriladi${s.attention?.quietActive ? '. Hozir jim' : ''}. Telefondagi DS Admin uçun ham amal qiladi.` : 'Öçiq: tunda ham hamma bildirişnoma keladi.'}><Switch label="Jim soatlar" on={now !== null} disabled={act.busy || !s.attention || !ok} onFlip={on => put(on ? { from, to } : { off: true }, on ? `Jim soatlar: ${from} dan ${to} gaça` : 'Jim soatlar öçirildi')} /></Line>
    <form className="line" onSubmit={e => { e.preventDefault(); if (ok) put({ from, to }, `Jim soatlar: ${from} dan ${to} gaça`); }}><span><b>Vaqti</b><small>Boşlaniş va tugaş soati.</small></span><div className="inline hours"><Field label="Dan" value={from} onChange={setFrom} max={5} placeholder="23:00" error={HOUR.test(from) ? null : '23:00 kabi'} /><Field label="Gaça" value={to} onChange={setTo} max={5} placeholder="09:00" error={HOUR.test(to) ? null : '09:00 kabi'} /><button type="submit" className="btn" disabled={!ok || act.busy || (now?.from === from && now?.to === to)}>{now ? 'Saqlaş' : 'Yoqiş'}</button></div></form>
    {act.error && <div className="fail" role="alert">{act.error}</div>}
    <h2>Bu kompyuterda</h2>
    <Line title="Bildirişnoma qanday çiqadi" text="Ovozsiz, ekranning öng pastida. Qizili siz bosmaguningizça turadi. Oynani yopsangiz ham dastur soat yonida işlab turadi." />
  </>;
}

function Computer({ k, s }: { k: Kit; s: State }): JSX.Element {
  const [ask, setAsk] = useState<'one' | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  const out = async (): Promise<void> => {
    setBusy(true);
    const r = await k.store.api.post(ask === 'all' ? '/auth/logout-all' : '/auth/logout', {});
    setBusy(false);
    // Leaving this computer always works, also without internet; "all devices" only counts when the server said yes.
    if (ask === 'all' && !r.ok) { k.say(failText(r)); return; }
    k.store.signedOut();
  };
  return <>
    <h2>Şu kompyuter</h2>
    <Line title="Windows bilan birga yoqilsin" text="Kompyuter yonganda dastur soat yonida özi işga tuşadi, bildirişnomalar kelaveradi."><Switch label="Windows bilan birga yoqilsin" on={s.autostart} onFlip={on => k.store.setAutostart(on)} /></Line>
    <Line title="Versiya" text={`DS Admin ${s.version}`} />
    <Line title="Çiqiş" text="Kompyuterdan ketayotganda Win+L bosing. Şu kompyuterda boşqa işlamasangiz, çiqing."><button type="button" className="btn" onClick={() => setAsk('one')}>Çiqiş</button><button type="button" className="btn danger" onClick={() => setAsk('all')}>Hamma qurilmadan çiqiş</button></Line>
    {ask && <div className="ask sure" role="alertdialog" aria-label="Çiqişni tasdiqlaş"><b>{ask === 'all' ? 'Hamma qurilmadan çiqasizmi?' : 'Şu kompyuterdan çiqasizmi?'}</b>
      <p>{ask === 'all' ? 'Telefoningizdagi DS Admin ham çiqadi: qayta kirmaguningizça bildirişnoma kelmaydi.' : 'Qayta kiriş uçun Telegramga kod keladi. Telefoningizdagi DS Admin işlayveradi.'}</p>
      <div className="row"><button type="button" className="btn danger" disabled={busy} onClick={() => void out()}>{busy ? 'Kuting…' : 'Ha, çiqaman'}</button><button type="button" className="btn" disabled={busy} onClick={() => setAsk(null)}>Orqaga</button></div></div>}
  </>;
}
