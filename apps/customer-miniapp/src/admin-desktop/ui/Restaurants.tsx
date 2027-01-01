import { useEffect, useState } from 'react';
import { clean, closedText, openDays, openDayText, PAUSE_REASONS, shopMissing, shopOpen, shopState, typedPhone, type Ratings, type RestaurantFull } from '../core/control';
import { failText } from '../core/errors';
import { dayName, fold, num, phoneText, stamp } from '../core/format';
import type { State } from '../core/store';
import type { ChatRef } from './Chats';
import { useRows } from './Couriers';
import { Chips, Dialog, Dot, Field, Head, MAYBE_MADE, Old, Photo, PictureButton, SecretDialog, Tabs, useAsk, useSend, type Kit, type Secret } from './ctlParts';
import { Icon } from './icons';
import { Empty } from './moneyParts';
import { IconButton, useKeys, usePoll, type Call } from './parts';
import { RemoveDialog } from './Taxi';

export interface RestaurantsProps extends Kit {
  s: State; target: { id: string | null; pause?: boolean; n: number } | null; onCall: (c: Call) => void; onChat: (ref: ChatRef) => void; onPoint: (id: string) => void;
}
const secretOf = (r: { name: string; slug: string; password: string }): Secret => ({
  title: `${r.name}: DS Restoran ilovasiga kiriş`, rows: [['Login', r.slug], ['Parol', r.password]], copy: `DS Restoran\nLogin: ${r.slug}\nParol: ${r.password}`, note: 'Parol faqat hozir körinadi, tizim uni saqlamaydi. Restoran xodimlariga özingiz yuboring.',
});
type Show = 'ALL' | 'OPEN' | 'CLOSED' | 'RATING';

export function Restaurants(p: RestaurantsProps): JSX.Element {
  const q = usePoll<{ restaurants: RestaurantFull[] }>(x => p.store.api.get(x), '/restaurants', 30_000, p.on), marks = usePoll<Ratings>(x => p.store.api.get(x), '/ratings', 120_000, p.on);
  const [show, setShow] = useState<Show>('ALL');
  const [text, setText] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [closing, setClosing] = useState<{ ids: string[]; open: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<Secret | null>(null);
  useEffect(() => { if (!p.target) return; setShow('ALL'); setText(''); if (p.target.id) setSel(p.target.id); if (p.target.pause) setClosing({ ids: [], open: false }); }, [p.target]);
  const reload = async (): Promise<void> => { await Promise.all([q.reload(), p.store.refresh()]); };
  const all = q.data?.restaurants ?? [], find = fold(text), rate = new Map((marks.data?.restaurants ?? []).map(r => [r.slug, r])), today = new Map<string, number>();
  for (const o of p.s.today?.list ?? []) today.set(o.restaurantId, (today.get(o.restaurantId) ?? 0) + 1);
  const noPoint = new Set(p.s.points.filter(x => x.lat === null).map(x => x.id));
  const missing = (r: RestaurantFull): string[] => [...(noPoint.has(r.id) ? ['xaritada nuqtasi yöq'] : []), ...shopMissing(r)];
  const rows = all.filter(r => (show === 'ALL' || (show === 'OPEN') === shopOpen(r)) && (!find || fold(`${r.name} ${r.slug}`).includes(find) || (r.phone ?? '').includes(text.trim()))).sort((a, b) => Number(shopOpen(b)) - Number(shopOpen(a)) || Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
  const now = rows.find(r => r.id === sel) ?? rows[0] ?? null, closed = all.filter(r => r.isActive && r.isPaused);
  useRows(p.on && show !== 'RATING', rows.map(r => r.id), now?.id ?? null, setSel);
  useKeys(p.on && show !== 'RATING', (e, typing) => { if (!typing && !e.ctrlKey && e.code === 'KeyF') { e.preventDefault(); document.querySelector<HTMLInputElement>('.shops input[type=search]')?.focus(); } });
  const open = all.filter(shopOpen).length;
  return (
    <section className="page table shops" hidden={!p.on} aria-label="Restoranlar">
      <header className="bar"><h1>Restoranlar</h1><Tabs<Show> label="Körsatiş" list={[['ALL', `Hammasi ${all.length || ''}`], ['OPEN', `Oçiq ${open || ''}`], ['CLOSED', `Yopiq ${all.length - open || ''}`], ['RATING', 'Mijozlar bahosi']]} value={show} onPick={setShow} />
        {show !== 'RATING' && <input type="search" className="field slim" placeholder="Nomi yoki telefoni" aria-label="Restoran qidiriş" value={text} onChange={e => setText(e.target.value)} />}<span className="gap" /><Old error={q.data ? q.error : null} />
        {closed.length > 1 && <button type="button" className="btn small" onClick={() => setClosing({ ids: closed.map(r => r.id), open: true })}>{closed.length} tasini oçiş</button>}
        <button type="button" className="btn small" disabled={!all.length} onClick={() => setClosing({ ids: [], open: false })}><Icon n="calendar" s={17} />Vaqtinça yopiş</button><button type="button" className="btn small" onClick={() => setAdding(true)}><Icon n="plus" s={18} />Qöşiş</button></header>
      {show === 'RATING' ? <Marks d={marks.data} error={marks.error} /> : <div className="split">
        <div className="grid shop1" role="table" aria-label="Restoranlar"><div className="tr head" role="row">{['Restoran', 'Holati', 'Bugun', 'Baho, 30 kun', 'Yetişmaydi'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
          <div className="scroll">{rows.map(r => { const st = shopState(r), m = rate.get(r.slug)?.last30, no = missing(r); return <div key={r.id} className="tr" role="row" data-row={r.id} aria-selected={r === now} onClick={() => setSel(r.id)}>
            <b role="cell">{r.name}</b><span role="cell" title={st.text}><Dot tone={st.dot}>{st.text}</Dot></span><span role="cell">{today.get(r.id) ? `${today.get(r.id)} ta` : ''}</span><span role="cell">{m?.avg ? <>{m.avg.toFixed(1).replace('.', ',')} <em>{m.count} ta</em></> : ''}</span><span role="cell" title={no.join(', ')}>{no.length > 0 && <span className="chip warnc">{no[0]}{no.length > 1 && `, +${no.length - 1}`}</span>}</span></div>; })}
            {!rows.length && <Empty error={q.error} wait={!q.data} title={all.length ? 'Topilmadi' : 'Restoran yöq'} text={all.length ? 'Yozuvni yoki filtrni özgartiring.' : '«Qöşiş»ni bosing: ilovaga kiriş uçun parol beriladi.'} />}</div></div>
        {now ? <Place key={now.id} p={p} r={now} missing={missing(now)} mark={rate.get(now.slug)} reload={reload} onSecret={setSecret} onClosing={(id, o) => setClosing({ ids: [id], open: o })} /> : <aside className="card"><div className="empty mid"><b>Restoran tanlanmagan</b></div></aside>}
      </div>}
      <footer className="keys">{show === 'RATING' ? 'Baho restoran ilovasida ham xuddi şunday körinadi' : <><kbd>↑↓</kbd> keyingi restoran<kbd>F</kbd> qidiriş</>}<span className="gap" />Menyu va narxlarni restoran özi boşqaradi</footer>
      {closing && all.length > 0 && <ClosingDialog p={p} all={all} start={closing} reload={reload} onClose={() => setClosing(null)} />}
      {adding && <NewShop p={p} reload={reload} onClose={() => setAdding(false)} onSecret={setSecret} />}
      {secret && <SecretDialog k={p} s={secret} onDone={() => setSecret(null)} />}
    </section>
  );
}

function Place({ p, r, missing, mark, reload, onSecret, onClosing }: { p: RestaurantsProps; r: RestaurantFull; missing: string[]; mark: Ratings['restaurants'][number] | undefined; reload: () => Promise<void>; onSecret: (s: Secret) => void; onClosing: (id: string, open: boolean) => void }): JSX.Element {
  const [box, setBox] = useState<'edit' | 'password' | 'pin' | 'staff' | 'remove' | null>(null);
  const [version, setVersion] = useState(0);
  const [id, setId] = useState('');
  const act = useSend(p.store, reload), a = useAsk(p, reload);
  const st = shopState(r), show = (b: typeof box): void => { act.clear(); setBox(b); };
  return (
    <aside className="card" aria-label={`Restoran: ${r.name}`}>
      <Head><Photo k={p} url={`/api/v1/miniapp/restaurants/${r.id}/image?v=${version}`} name={r.name} s={48} /><span className="what sel"><b>{r.name}</b><span>Login: {r.slug}</span></span><IconButton n="pen" label="Telefon va manzilni tahrirlaş" className="btn" onClick={() => show('edit')} /></Head>
      <div className="scroll">
        <div className={`note ${st.dot === 'green' ? 'plain' : st.dot === 'red' ? 'red' : ''} withbtn`}><b><Dot tone={st.dot}>{st.text}</Dot></b>{r.isActive && <button type="button" className="btn small" onClick={() => onClosing(r.id, r.isPaused)}>{r.isPaused ? 'Hozir oçiş' : 'Vaqtinça yopiş'}</button>}</div>
        {missing.length > 0 && <div className="note plain"><b>Yetişmaydi</b>{missing.join(', ')}</div>}
        <div>{[r.phone, r.phone2].map((x, i) => x && <button key={i} type="button" className="fact press" onClick={() => p.onCall({ name: r.name, phone: x })}><span>{i ? 'Ikkinçi telefon' : 'Telefon'}</span><b>{phoneText(x)}</b></button>)}
          <div className="fact"><span>Manzil</span><b>{r.address ?? 'kiritilmagan'}</b></div><div className="fact"><span>Kartalari</span><b>{r.enabledCards} ta faol{r.pendingCards > 0 && `, ${r.pendingCards} ta kutmoqda`}</b></div>
          <div className="fact"><span>Jami baho</span><b>{mark?.avg ? `${mark.avg.toFixed(1).replace('.', ',')}, ${mark.count} ta` : 'hali yöq'}</b></div><div className="fact"><span>Telegram xodimi</span><b>{r.staffLinked ? 'ulangan' : 'ulanmagan'}</b></div><div className="fact"><span>Moliya kodi</span><b>{r.hasFinancePin ? 'berilgan' : 'berilmagan'}</b></div></div>
      </div>
      <div className="row"><button type="button" className="btn primary grow" onClick={() => p.onChat({ kind: 'SHOP', id: r.id })}><Icon n="chat" s={17} />Çat</button><button type="button" className="btn grow" onClick={() => p.onPoint(r.id)}><Icon n="pin" s={17} />Xaritadagi nuqta</button></div>
      <div className="two2"><button type="button" className="btn" onClick={() => show('password')}><Icon n="lock" s={17} />Yangi parol</button><button type="button" className="btn" onClick={() => show('pin')}><Icon n="key" s={17} />Moliya kodi</button>
        <PictureButton k={p} path={`/restaurants/${r.id}/image`} text="Rasm, logo" done={`${r.name}: rasm saqlandi`} onDone={() => setVersion(v => v + 1)} /><button type="button" className="btn" onClick={() => { setId(''); show('staff'); }}><Icon n="user" s={17} />Telegram xodimi</button>
        <button type="button" className={`btn ${r.isActive ? 'reddish' : ''}`} onClick={() => a.ask(r.isActive
          ? { title: `${r.name} töxtatilsinmi?`, text: 'Mijozlarga umuman körinmaydi va xodimlari ilovadan çiqadi. Bir neça kunga yopiş uçun «Vaqtinça yopiş»ni işlating.', go: 'Ha, töxtataman', danger: true, done: `${r.name} töxtatildi`, call: ['PUT', `/restaurants/${r.id}/active`, { active: false }] }
          : { title: `${r.name} qayta yoqilsinmi?`, text: 'Restoran mijozlarga yana körinadi.', go: 'Ha, yoqaman', done: `${r.name} yoqildi`, call: ['PUT', `/restaurants/${r.id}/active`, { active: true }] })}>{r.isActive ? 'Töxtatiş' : 'Qayta yoqiş'}</button>
        <button type="button" className="btn reddish" onClick={() => show('remove')}><Icon n="trash" s={17} />Olib taşlaş</button></div>
      {box === 'edit' && <ContactDialog p={p} r={r} reload={reload} onClose={() => setBox(null)} />}
      {box === 'password' && <Dialog title={`${r.name}: yangi parol berilsinmi?`} text="Eski parol işlamaydi, restoran hamma qurilmadan çiqadi. Buyurtma qabul qilişi uçun qayta kirişi kerak." go="Ha, yangi parol" danger={r.hasPassword} busy={act.busy} error={act.error} onClose={() => setBox(null)}
        onGo={() => void act.send<{ name: string; slug: string; password: string }>('POST', `/restaurants/${r.id}/password`, {}, x => { setBox(null); onSecret(secretOf(x)); })} />}
      {box === 'pin' && <Dialog title={`${r.name}: moliya kodi berilsinmi?`} text={`${r.hasFinancePin ? 'Eski kod işlamaydi. ' : ''}Bu kod bilan restoran egasi ilovada pul hisobotini köradi, xodimlar körmaydi.`} go="Ha, kod beriş" busy={act.busy} error={act.error} onClose={() => setBox(null)}
        onGo={() => void act.send<{ name: string; pin: string }>('POST', `/restaurants/${r.id}/finance-pin`, {}, x => { setBox(null); onSecret({ title: `${x.name}: moliya kodi`, rows: [['Kod', x.pin]], copy: x.pin, note: 'Kod faqat hozir körinadi. Uni restoran egasiga ayting, xodimlarga emas.' }); })} />}
      {box === 'staff' && <Dialog title={`${r.name}: Telegram xodimi`} text="Şu odam botda restoran buyurtmalarini boşqaradi. Oldin ulangani örniga yoziladi." go="Ulaş" disabled={!/^\d{5,20}$/.test(id.trim())} busy={act.busy} error={act.error} onClose={() => setBox(null)}
        onGo={() => void act.send('PUT', `/restaurants/${r.id}/staff`, { telegramId: id.trim() }, () => { p.say(`${r.name}: Telegram xodimi ulandi`); setBox(null); })}><Field label="Telegram ID" value={id} onChange={setId} max={20} hint="Odam botga /id deb yozsa, raqami çiqadi" /></Dialog>}
      {box === 'remove' && <RemoveDialog k={p} base={`/restaurants/${r.id}`} name={r.name} reload={reload} onClose={() => setBox(null)} />}
      {a.node}
    </aside>
  );
}

const phoneBad = (t: string): boolean => t.trim() !== '' && typedPhone(t) === null;
function ContactDialog({ p, r, reload, onClose }: { p: RestaurantsProps; r: RestaurantFull; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const [address, setAddress] = useState(r.address ?? '');
  const [one, setOne] = useState(r.phone ? phoneText(r.phone) : '');
  const [two, setTwo] = useState(r.phone2 ? phoneText(r.phone2) : '');
  const act = useSend(p.store, reload);
  /** A number that was not touched goes back as it was, even when it is a short city number. */
  const value = (t: string, was: string | null): string | null => (was && t === phoneText(was) ? was : t.trim() === '' ? '' : typedPhone(t));
  const a = value(one, r.phone), b = value(two, r.phone2);
  return (
    <Dialog title={`${r.name}: telefon va manzil`} text="Kuryer va taksi haydovçisi şu manzil va telefonni köradi." go="Saqlaş" disabled={clean(address).length < 3 || a === null || b === null} busy={act.busy} error={act.error} onClose={onClose}
      onGo={() => void act.send('PUT', `/restaurants/${r.id}/contact`, { pickupAddress: clean(address), pickupPhone: a, pickupPhone2: b }, () => { p.say(`${r.name}: saqlandi`); onClose(); })}>
      <Field area label="Manzil" value={address} onChange={setAddress} /><Field label="Telefon" type="tel" value={one} onChange={setOne} max={20} error={a === null ? '+998 va 9 raqam yozing' : null} /><Field label="Ikkinçi telefon, şart emas" type="tel" value={two} onChange={setTwo} max={20} error={b === null ? '+998 va 9 raqam yozing' : null} />
    </Dialog>
  );
}

function NewShop({ p, reload, onClose, onSecret }: { p: RestaurantsProps; reload: () => Promise<void>; onClose: () => void; onSecret: (s: Secret) => void }): JSX.Element {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const act = useSend(p.store, reload);
  return (
    <Dialog title="Restoran yoki dökon qöşiş" text="Ilovaga kiriş uçun login va parol keyingi oynada çiqadi. Menyu, karta va xaritadagi nuqta keyin qöşiladi." go="Qöşiş" disabled={clean(name).length < 2 || clean(address).length < 3 || phoneBad(phone)} busy={act.busy} error={act.error} onClose={onClose}
      onGo={() => void act.send<{ name: string; slug: string; password: string }>('POST', '/restaurants', { name: clean(name), pickupAddress: clean(address), ...(typedPhone(phone) ? { pickupPhone: typedPhone(phone) } : {}) }, r => { onClose(); onSecret(secretOf(r)); }, { NO_ANSWER: MAYBE_MADE })}>
      <Field label="Nomi" value={name} onChange={setName} max={80} /><Field area label="Manzil" value={address} onChange={setAddress} placeholder="Köça, uy, möljal" /><Field label="Telefon, şart emas" type="tel" value={phone} onChange={setPhone} max={20} placeholder="+998 90 123 45 67" error={phone.replace(/\D/g, '').length > 9 && phoneBad(phone) ? '+998 va 9 raqam yozing' : null} />
    </Dialog>
  );
}

/** Closing for a holiday, for one place or for many; the same window opens them again. The server takes them one by one, so a refusal of one never stops the others. */
function ClosingDialog({ p, all, start, reload, onClose }: { p: RestaurantsProps; all: RestaurantFull[]; start: { ids: string[]; open: boolean }; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const list = all.filter(r => r.isActive && r.isPaused === start.open || start.ids.includes(r.id)).sort((a, b) => a.name.localeCompare(b.name));
  const [names] = useState(() => list.map(r => [r.id, r.name] as const));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(start.ids));
  const [reason, setReason] = useState('HOLIDAY');
  const [day, setDay] = useState<string>(openDays()[2]!);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState<string[]>([]);
  const left = names.filter(([id]) => chosen.has(id) && !done.has(id));
  const go = async (): Promise<void> => {
    setBusy(true); setError(null);
    const ok = new Set(done), bad: string[] = [], waiting = [...wait];
    for (const [id, name] of left) {
      const r = await p.store.api.send<{ waitingOrders?: number }>('PUT', `/restaurants/${id}/pause`, start.open ? { paused: false } : { paused: true, reason, openDay: day === 'ME' ? null : day });
      if (r.ok) { ok.add(id); setDone(new Set(ok)); if (r.data.waitingOrders) waiting.push(`${name}: ${r.data.waitingOrders} ta`); } else { bad.push(`${name}: ${failText(r)}`); if (r.status === 0) break; }
    }
    await reload();
    setBusy(false); setWait(waiting);
    if (bad.length) { setError(`${ok.size ? `${ok.size} tasi ${start.open ? 'oçildi' : 'yopildi'}. ` : ''}${bad.join(' ')}`); return; }
    if (waiting.length) return;
    p.say(start.open ? `${ok.size} ta joy oçildi` : `${ok.size} ta joy yopildi`);
    onClose();
  };
  const finished = done.size > 0 && left.length === 0 && !error, seen = `${closedText(reason)}${day === 'ME' ? '' : `, ${dayName(day)} oçiladi`}`;
  if (finished && wait.length) return <Dialog title={`${done.size} ta joy yopildi`} text="Lekin qabul qilinmagan buyurtmalar qoldi. Mijozlarga qönğiroq qilib, hal qiling." back={null} go="Tuşundim" onGo={onClose} onClose={onClose}><div className="note red"><b>{wait.join(', ')}</b></div></Dialog>;
  const one = names.length === 1 || start.ids.length === 1 ? names.find(([id]) => id === start.ids[0])?.[1] : null;
  return (
    <Dialog wide title={start.open ? 'Qaysi joylar oçilsin?' : 'Vaqtinça yopiş'} text={start.open ? 'Oçilgan joy darhol buyurtma ola boşlaydi.' : 'Menyu körinib turadi, lekin buyurtma berib bölmaydi. Hozirgi buyurtmalar oxirigaça boradi.'} go={left.length ? `${left.length === 1 ? left[0]![1] : `${left.length} ta joy`}ni ${start.open ? 'oçiş' : 'yopiş'}` : start.open ? 'Oçiş' : 'Yopiş'} disabled={!left.length} busy={busy} error={error} onGo={() => void go()} onClose={onClose}>
      <div className="row mid2"><span className="lab">{one ? 'Yana joy qöşsa böladi' : 'Joylarni tanlang'}</span><span className="gap" /><button type="button" className="link" onClick={() => setChosen(chosen.size === names.length ? new Set() : new Set(names.map(([id]) => id)))}>{chosen.size === names.length ? 'Heç biri' : 'Hammasi'}</button></div>
      <div className="chips many" role="group" aria-label="Joylar">{names.map(([id, name]) => <button key={id} type="button" role="checkbox" aria-checked={chosen.has(id)} disabled={busy || done.has(id)} onClick={() => setChosen(x => { const n = new Set(x); if (!n.delete(id)) n.add(id); return n; })}>{(chosen.has(id) || done.has(id)) && <Icon n="check" s={15} />}{name}</button>)}</div>
      {!start.open && <><span className="lab">Sababi</span><Chips label="Sababi" list={PAUSE_REASONS} value={reason} onPick={setReason} disabled={busy} />
        <span className="lab">Qaysi kuni oçiladi</span><Chips label="Qaysi kuni oçiladi" list={[...openDays().map(d => [d, openDayText(d)] as const), ['ME', 'Özim oçaman']]} value={day} onPick={setDay} disabled={busy} />
        <div className="seen"><span className="lab">Mijoz şunday köradi</span><div><span className="what"><Dot tone="amber">{seen}</Dot>{day !== 'ME' && <span>Şu kuni restoran iş boşlaydigan soatda özi oçiladi</span>}</span></div></div></>}
    </Dialog>
  );
}

function Marks({ d, error }: { d: Ratings | null; error: string | null }): JSX.Element {
  const score = (x: number | null): string => (x === null ? '' : x.toFixed(1).replace('.', ','));
  return (
    <div className="split marks">
      <div className="grid mark1" role="table" aria-label="Baholar"><div className="tr head" role="row">{['Restoran', 'Mijoz köradi', '30 kun', 'Baholar'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{[...(d?.restaurants ?? [])].sort((a, b) => b.score - a.score).map(r => <div key={r.slug} className="tr" role="row"><b role="cell">{r.name}</b><b role="cell">{r.count ? score(r.score) : ''}</b><span role="cell" className={r.last30.avg !== null && r.last30.avg < 4 ? 'bad' : ''}>{score(r.last30.avg)}</span><span role="cell">{num(r.count)} ta</span></div>)}
          {!d?.restaurants.length && <Empty error={error} wait={!d} title="Hali baho yöq" text="Mijozlar buyurtmadan keyin baho beradi." />}</div></div>
      <div className="card"><h3>Oxirgi past baholar</h3><div className="scroll">{d?.lowRecent.map((x, i) => <div key={i} className="move"><span className={`chip ${x.stars < 3 ? 'bad' : 'warnc'}`}><Icon n="star" s={14} />{x.stars}</span><span className="what wrap"><b>{x.restaurant}</b><span>{[x.reasons.map(c => d.reasonLabels[c] ?? c).join(', '), x.note && `«${x.note}»`].filter(Boolean).join('. ') || 'Izoh yozilmagan'}</span></span><small>{stamp(x.at)}</small></div>)}
        {d && !d.lowRecent.length && <p className="empty">Past baho yöq.</p>}</div></div>
    </div>
  );
}
