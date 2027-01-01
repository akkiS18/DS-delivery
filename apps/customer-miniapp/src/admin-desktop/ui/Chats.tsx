import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { hasOrder, quickReplies, splitShops, ticketPreview, waitingShops } from '../core/chats';
import { failText } from '../core/errors';
import { clock, dayName, dayKey, nearDay, phoneText, som, stamp } from '../core/format';
import { Outbox } from '../core/outbox';
import { finishedLine, payText, roadOf } from '../core/road';
import type { State, Store } from '../core/store';
import type { CustomerProfile, Order, RestaurantRow, ShopChatRow, ShopThread, TicketRow, TicketThread } from '../core/types';
import { Icon } from './icons';
import { Avatar, IconButton, Kbd, Pick, useKeys, usePoll, type Call } from './parts';

/** SHOP with an id "new:<restaurant>" = nothing is written there yet. */
export interface ChatRef { kind: 'TICKET' | 'SHOP'; id: string }
type Tab = 'customers' | 'shops' | 'history';

export interface ChatsProps {
  store: Store; s: State; on: boolean; target: { ref: ChatRef; n: number } | null; say: (t: string) => void;
  onCall: (c: Call) => void; onOrder: (o: Order) => void; onCustomer: (id: string) => void; onNewOrder: (customerId: string) => void;
}

const when = (iso: string): string => { const k = dayKey(Date.parse(iso)); return k === dayKey() ? clock(iso) : nearDay(k) || dayName(k); };

function Row({ name, text, at, count, on, call, onPick }: { name: string; text: string; at: string; count: number; on: boolean; call?: boolean; onPick: () => void }): JSX.Element {
  return (
    <button type="button" className="talk" aria-current={on} onClick={onPick}><Avatar name={name} /><span className="what"><b>{name}</b><span className={call ? 'bad' : ''}>{text}</span></span>
      <span className="end"><small>{when(at)}</small>{count > 0 && <i>{count}</i>}</span></button>
  );
}

const Ticks = ({ seen }: { seen: boolean }): JSX.Element => (
  <span className={`ticks ${seen ? 'two' : ''}`} role="img" aria-label={seen ? 'öqilgan' : 'yuborilgan'}><Icon n="check" s={13} w={2.4} />{seen && <Icon n="check" s={13} w={2.4} />}</span>
);
interface Bubble { id: string; mine: boolean; text: string; note: string; /** my message: sent, or already read */ tick?: 'sent' | 'seen'; gone?: boolean; bad?: ReactNode; day: string; card?: ReactNode }
function Talk({ list, foot }: { list: Bubble[]; foot?: ReactNode }): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const last = list.at(-1)?.id;
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [last]);
  return (
    <div className="talkbody" ref={box}>
      <span className="gap" />
      {list.map((m, i) => <div key={m.id} className="line">{m.day !== list[i - 1]?.day && <span className="date">{nearDay(m.day) || dayName(m.day)}</span>}
        {m.card ?? <div className={`msg ${m.mine ? 'mine' : ''}${m.gone ? ' gone' : ''}${m.bad ? ' bad' : ''}`}>{m.text}<small>{m.note}{m.tick && <Ticks seen={m.tick === 'seen'} />}</small>{m.bad}</div>}</div>)}
      {foot}
    </div>
  );
}

/** Enter sends, Shift Enter = a new line. What is not sent yet stays with its conversation. */
function Writer({ id, drafts, hint, quick, on, onSend }: { id: string; drafts: Map<string, string>; hint: string; quick: string[]; on: boolean; onSend: (t: string) => void }): JSX.Element {
  const [text, setText] = useState(() => drafts.get(id) ?? '');
  const field = useRef<HTMLTextAreaElement>(null);
  const put = (t: string): void => { setText(t); drafts.set(id, t); };
  useEffect(() => { const f = field.current; if (f) { f.style.height = '0'; f.style.height = `${Math.min(112, f.scrollHeight + 2)}px`; } }, [text]);
  useEffect(() => { if (on) field.current?.focus(); }, [on]);
  const send = (): void => { const t = text.trim(); if (t) { put(''); onSend(t); } };
  const ready = (t: string): void => { put(text.trim() ? `${text.trim()} ${t}` : t); field.current?.focus(); };
  useKeys(on && quick.length > 0, e => { const q = e.altKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code) ? quick[Number(e.code.slice(5)) - 1] : undefined; if (q) { e.preventDefault(); ready(q); } });
  return (
    <>
      {quick.length > 0 && <div className="quick">{quick.map((q, i) => <button key={q} type="button" onClick={() => ready(q)}>{q}<Kbd>Alt {i + 1}</Kbd></button>)}</div>}
      <div className="write"><textarea ref={field} rows={1} aria-label={hint} placeholder={`${hint}. Enter yuboradi, Shift Enter yangi qator`} maxLength={1000} value={text} onChange={e => put(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <button type="button" className="btn primary" disabled={!text.trim()} onClick={send}><Icon n="send" s={18} />Yuboriş</button></div>
    </>
  );
}

const Fact = ({ k, v }: { k: string; v: ReactNode }): JSX.Element => <div className="fact"><span>{k}</span><b>{v}</b></div>;

/** The order the conversation is about, live while it runs. */
function OrderFacts({ s, o, onOpen }: { s: State; o: Order; onOpen: () => void }): JSX.Element {
  const r = roadOf(o, (s.merged.byOrder.get(o.code) ?? []).find(p => !p.acked)?.kind ?? null, null, Date.now());
  return (
    <>
      <header><h2>{o.code}</h2><span className={`chip ${o.stage === 'DELIVERED' ? 'ok' : ''}`}>{o.stage === 'DELIVERED' ? 'Yetkazildi' : o.stage === 'CANCELLED' ? 'Bekor' : r?.title ?? 'Jarayonda'}</span></header>
      <Fact k="Restoran" v={o.restaurantName} />
      {o.delivery.courierName && <Fact k="Kuryer" v={o.delivery.courierName} />}
      <Fact k="Tuşgan" v={stamp(o.createdAt)} />
      {o.stage !== 'IN_PROGRESS' && <Fact k="Tugagan" v={finishedLine(o)} />}
      <Fact k="Taomlar" v={o.items.map(i => (i.quantity > 1 ? `${i.name} ${i.quantity}` : i.name)).join(', ')} />
      <Fact k="Summa" v={`${som(o.totalSom)}, ${payText(o.paymentMethod).toLowerCase()}`} />
      {o.rating !== null && <Fact k="Bahosi" v={o.rating} />}
      <button type="button" className="btn wide" onClick={onOpen}><Icon n="map" s={18} />Buyurtmani oçiş</button>
    </>
  );
}

function useOrder(store: Store, s: State, code: string | null | undefined): Order | null {
  const [old, setOld] = useState<Order | null>(null);
  const wanted = hasOrder(code) ? code : null;
  useEffect(() => { let live = true; if (wanted) void store.findOrder(wanted).then(o => { if (live) setOld(o); }); return () => { live = false; }; }, [wanted, store]);
  return useMemo(() => (wanted ? store.orderByCode(wanted) ?? (old?.code === wanted ? old : null) : null), [wanted, old, s.today, store]); // eslint-disable-line react-hooks/exhaustive-deps
}

interface Side { p: ChatsProps; box: Outbox; drafts: Map<string, string>; reload: () => void }

function Ticket({ id, p, box, drafts, reload, onMoved }: Side & { id: string; onMoved: () => void }): JSX.Element {
  const { store, s, on, say, onCall, onOrder } = p;
  const { data: t, error, reload: again } = usePoll<TicketThread>(x => store.api.get(x), `/tickets/${id}`, 5000, on && s.active);
  const profile = usePoll<CustomerProfile>(x => store.api.get(x), t?.customer.id ? `/customers/${t.customer.id}/profile` : null, 0, on);
  const order = useOrder(store, s, t?.ticket.orderCode);
  const [busy, setBusy] = useState(false);
  const freshRef = useRef(again);
  freshRef.current = again;
  const key = `T${id}`;
  useEffect(() => { reads.set(key, () => freshRef.current()); return () => { reads.delete(key); }; }, [key]);
  if (!t) return <><section className="talkmain"><p className="empty">{error ?? 'Yuklanmoqda…'}</p></section><aside /></>;
  const k = t.ticket;
  const done = k.status === 'RESOLVED', theirs = k.status === 'IN_PROGRESS' && !k.mine;
  const name = t.customer.name ?? 'Ismi yozilmagan';
  /** One press may need two steps on the server (a conversation nobody has taken is taken first). */
  const run = async (steps: Array<[string, object]>, ok: string): Promise<boolean> => {
    setBusy(true);
    let bad: string | null = null;
    for (const [path, body] of steps) {
      const r = await store.api.post(`/tickets/${id}/${path}`, { clientKey: crypto.randomUUID(), ...body });
      if (!r.ok) { bad = failText(r); break; }
    }
    await again(); reload(); setBusy(false);
    say(bad ?? ok);
    return !bad;
  };
  const list: Bubble[] = [
    ...t.messages.map((m): Bubble => ({
      id: m.id, mine: m.from === 'ADMIN', text: m.text, gone: m.deleted, day: dayKey(Date.parse(m.at)),
      note: `${m.byName ? `${m.byName}, ` : ''}${clock(m.at)}${m.deleted ? ', öçirilgan' : m.failed ? ', yetib bormadi' : ''}`,
      ...(m.from === 'ADMIN' && !m.deleted && !m.failed ? { tick: t.customerSeenAt && t.customerSeenAt >= m.at ? 'seen' as const : 'sent' as const } : {}),
    })),
    ...box.of(key).map((o): Bubble => ({ id: o.key, mine: true, text: o.text, note: o.error ?? 'yuborilmoqda…', day: dayKey(), bad: o.error ? <Failed box={box} k={o.key} /> : undefined })),
  ];
  const c = profile.data;
  return (
    <>
      <section className="talkmain" aria-label={`Suhbat: ${name}`}>
        <header><Avatar name={name} s={34} /><span className="what"><b>{name}</b><span>{[t.customer.phone ? phoneText(t.customer.phone) : 'Telefoni yöq', t.customer.viaApp ? 'ilova' : 'Telegram'].join(', ')}</span></span>
          {t.customer.phone && <IconButton n="phone" label="Qönğiroq uçun QR kod" className="btn" onClick={() => onCall({ name, phone: t.customer.phone! })} />}
          {!done && t.others.length > 0 && k.mine && <Pick bare label="Boşqaga ötkaziş" value="" list={[['', 'Ötkaziş'], ...t.others.map(o => [o.telegramId, o.name] as const)]} onPick={v => { if (v && !busy) void run([['reassign', { targetTelegramId: v }]], 'Suhbat ötkazildi'); }} />}
          {done ? <span className="chip ok">Hal bölgan</span> : !theirs && <button type="button" className="btn" disabled={busy} onClick={() => void run([...(k.status === 'OPEN' ? [['claim', {}] as [string, object]] : []), ['resolve', {}]], `${name}: hal böldi`)}><Icon n="check" s={18} />Hal böldi</button>}
        </header>
        <Talk list={list} foot={done && k.assignedAdminName ? <span className="date">{k.assignedAdminName} suhbatni yopdi, {stamp(t.ticket.resolvedAt)}</span> : undefined} />
        {done ? <div className="closed"><span>Suhbat yopilgan. Yozsangiz, yana Mijozlar röyxatiga qaytadi.</span><button type="button" className="btn" disabled={busy} onClick={() => void run([['reopen', {}]], 'Suhbat qayta oçildi').then(ok => { if (ok) onMoved(); })}><Icon n="chat" s={18} />Yana yoziş</button></div>
          : theirs ? <div className="closed"><span>Bu suhbatni {k.assignedAdminName ?? 'boşqa administrator'} olib boryapti.</span>{t.me && <button type="button" className="btn" disabled={busy} onClick={() => void run([['reassign', { targetTelegramId: t.me }]], 'Suhbat sizga ötdi')}>Özimga oliş</button>}</div>
            : <Writer key={key} id={key} drafts={drafts} hint="Xabar yozing" quick={quickReplies(order)} on={on} onSend={x => void box.send(key, `/tickets/${id}/reply`, x)} />}
      </section>
      <aside>
        {hasOrder(k.orderCode) ? order ? <OrderFacts s={s} o={order} onOpen={() => onOrder(order)} /> : <header><h2>{k.orderCode}</h2></header> : <p className="empty side"><b>Buyurtmasiz murojaat</b>Mijoz umumiy savol bergan.</p>}
        <hr />
        <header><h2>{name}</h2>{c?.blocked ? <span className="chip bad">Bloklangan</span> : c && !c.cashAllowed ? <span className="chip warnc">Naqd yopiq</span> : null}</header>
        {c ? <><Fact k="Yetkazilgan" v={c.delivered ? `${c.delivered} ta, ${som(c.deliveredSom)}` : 'hali yöq'} /><Fact k="Bekor bölgan" v={`${c.cancelled} ta`} />{c.lastRating !== null && <Fact k="Oxirgi baho" v={c.lastRating} />}</>
          : <Fact k="Yetkazilgan" v={`${t.customer.earlierOrders} ta`} />}
        {t.customer.id && <div className="row"><button type="button" className="btn grow" onClick={() => p.onCustomer(t.customer.id!)}><Icon n="user" s={18} />Mijoz</button><button type="button" className="btn grow" onClick={() => p.onNewOrder(t.customer.id!)}><Icon n="plus" s={18} />Buyurtma</button></div>}
        <span className="gap" />
        <p className="hintline">{t.customer.viaApp ? 'Xabar mijozning ilovasida körinadi, telefoniga bildirişnoma boradi.' : 'Xabar ilova çatida körinadi, Telegramga matnsiz eslatma boradi.'}</p>
      </aside>
    </>
  );
}
/** The open conversations' own "read again", so a sent message is on the screen before its grey copy goes away. */
const reads = new Map<string, () => Promise<void>>();

const Failed = ({ box, k }: { box: Outbox; k: string }): JSX.Element => <span className="row"><button type="button" className="link" onClick={() => void box.again(k)}>Qayta yuboriş</button><button type="button" className="link" onClick={() => box.drop(k)}>Öçiriş</button></span>;

function Shop({ id, p, box, drafts, reload }: Side & { id: string }): JSX.Element {
  const { store, s, on, say, onCall, onOrder } = p;
  const fresh = id.startsWith('new:') ? id.slice(4) : null;
  // Opening it marks it as read for the restaurant, so it is asked only while somebody looks at this window.
  const { data: t, error, reload: again } = usePoll<ShopThread>(x => store.api.get(x), fresh ? null : `/restaurant-chats/${id}`, 5000, on && s.active);
  const order = useOrder(store, s, t?.chat.orderCode);
  const freshRef = useRef(again);
  freshRef.current = again;
  const key = `S${id}`;
  useEffect(() => { reads.set(key, () => freshRef.current()); return () => { reads.delete(key); }; }, [key]);
  const count = t?.messages.length;
  useEffect(() => { if (count) reload(); }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t && !fresh) return <><section className="talkmain"><p className="empty">{error ?? 'Yuklanmoqda…'}</p></section><aside /></>;
  const shop: RestaurantRow | undefined = s.restaurants.find(r => r.id === (fresh ?? t!.chat.restaurantId));
  const name = t?.chat.restaurantName ?? shop?.name ?? 'Restoran';
  const phone = t?.chat.restaurantPhone ?? shop?.phone ?? null;
  const food = t?.chat.kind === 'FEEDBACK';
  const offline = s.attention?.items.find(i => i.kind === 'RESTAURANT_OFFLINE' && i.restaurant?.id === (fresh ?? t?.chat.restaurantId));
  const called = async (m: string): Promise<void> => { const r = await store.api.post(`/restaurant-chats/calls/${m}/done`, {}); await again(); reload(); say(r.ok ? `${name}: gaplaşildi` : failText(r)); };
  const list: Bubble[] = [
    ...(t?.messages ?? []).map((m): Bubble => ({
      id: m.id, mine: m.from === 'ADMIN', text: m.text, day: dayKey(Date.parse(m.at)),
      note: `${m.from === 'ADMIN' && m.byName ? `${m.byName}, ` : food ? (m.from === 'CUSTOMER' ? 'mijoz, ' : 'restoran, ') : ''}${clock(m.at)}`,
      ...(m.from === 'ADMIN' ? { tick: m.seen ? 'seen' as const : 'sent' as const } : {}),
      card: m.call ? <div className="callcard" data-open={m.call.state === 'WAITING'}><span className="mark"><Icon n="phone" s={18} /></span><span className="what"><b>{m.call.state === 'WAITING' ? 'Qönğiroq söradi' : m.call.state === 'DONE' ? 'Gaplaşildi' : 'Restoran bekor qildi'}</b><span>{clock(m.at)}, {phoneText(m.call.phone)}</span></span>
        {m.call.state === 'WAITING' && <><button type="button" className="btn small" onClick={() => onCall({ name, phone: m.call!.phone })}>QR kod</button><button type="button" className="btn small" onClick={() => void called(m.id)}>Gaplaşdim</button></>}</div> : undefined,
    })),
    ...box.of(key).map((o): Bubble => ({ id: o.key, mine: true, text: o.text, note: o.error ?? 'yuborilmoqda…', day: dayKey(), bad: o.error ? <Failed box={box} k={o.key} /> : undefined })),
  ];
  const today = (s.today?.list ?? []).filter(o => o.restaurantId === (fresh ?? t?.chat.restaurantId)).length;
  return (
    <>
      <section className="talkmain" aria-label={`Suhbat: ${name}`}>
        <header><Avatar name={name} s={34} /><span className="what"><b>{name}</b><span>{food ? 'Mijoz bilan taom haqida' : offline ? offline.detail : phone ? phoneText(phone) : 'Telefoni kiritilmagan'}</span></span>
          {phone && <IconButton n="phone" label="Qönğiroq uçun QR kod" className="btn" onClick={() => onCall({ name, phone })} />}</header>
        {list.length ? <Talk list={list} /> : <p className="empty mid"><b>Hali yozişma yöq</b>Xabar restoran ilovasining Yordam bölimiga boradi.</p>}
        {food ? <div className="closed"><span>Bu suhbat restoran bilan mijoz orasida. Siz faqat öqiysiz.</span></div>
          : <Writer key={key} id={key} drafts={drafts} hint="Restoranga xabar yozing" quick={[]} on={on} onSend={x => void box.send(key, fresh ? `/restaurants/${fresh}/chat` : `/restaurant-chats/${id}/messages`, x)} />}
      </section>
      <aside>
        {order && <><OrderFacts s={s} o={order} onOpen={() => onOrder(order)} />{order.customer.phone && <button type="button" className="btn wide" onClick={() => onCall({ name: order.customer.name ?? 'Mijoz', phone: order.customer.phone! })}><Icon n="phone" s={18} />Mijozga qönğiroq</button>}<hr /></>}
        <header><h2>{name}</h2>{shop && <span className={`chip ${shop.isPaused ? 'warnc' : 'ok'}`}>{shop.isPaused ? 'Vaqtinça yopiq' : 'Işlayapti'}</span>}</header>
        {t?.rating && <><Fact k="Mijoz bahosi" v={t.rating.stars} />{t.rating.note && <p className="hintline">{t.rating.note}</p>}</>}
        <Fact k="Telefon" v={phone ? phoneText(phone) : 'kiritilmagan'} />
        {shop?.phone2 && <Fact k="Ikkinçi raqam" v={phoneText(shop.phone2)} />}
        <Fact k="Bugun" v={`${today} ta buyurtma`} />
      </aside>
    </>
  );
}

export function Chats(p: ChatsProps): JSX.Element {
  const { store, s, on, target } = p;
  const [tab, setTab] = useState<Tab>('customers');
  const [sel, setSel] = useState<Record<Tab, string | null>>({ customers: null, shops: null, history: null });
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [old, setOld] = useState<{ q: string; items: TicketRow[]; next: string | null } | null>(null);
  const drafts = useRef(new Map<string, string>()).current;
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const tickets = usePoll<{ active: TicketRow[] }>(x => store.api.get(x), '/tickets', 5000, on);
  const shops = usePoll<{ chats: ShopChatRow[] }>(x => store.api.get(x), '/restaurant-chats', 5000, on);
  const reload = (): void => { void tickets.reload(); void shops.reload(); };
  const box = useMemo(() => new Outbox((path, body) => store.api.post(path, body), draw, async (chat, answer) => {
    const made = (answer as { chatId?: string } | null)?.chatId;
    if (chat.startsWith('Snew:') && made) setSel(x => (x.shops === chat.slice(1) ? { ...x, shops: made } : x));
    await Promise.all([reads.get(chat)?.(), chat.startsWith('T') ? tickets.reload() : shops.reload()]);
  }), [store]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!target) return;
    const t: Tab = target.ref.kind === 'TICKET' ? 'customers' : 'shops';
    setTab(t); setSel(x => ({ ...x, [t]: target.ref.id }));
  }, [target]);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const asked = useRef(0);
  const history = async (from: string | null): Promise<void> => {
    const n = ++asked.current;
    const r = await store.api.get<{ items: TicketRow[]; nextCursor: string | null }>(`/tickets/history?${new URLSearchParams({ ...(from ? { cursor: from } : {}), ...(query ? { q: query.slice(0, 60) } : {}) })}`);
    if (n !== asked.current) return;
    if (r.ok) setOld(x => ({ q: query, items: [...(from && x?.q === query ? x.items : []), ...r.data.items], next: r.data.nextCursor })); else p.say(failText(r));
  };
  useEffect(() => { if (on && tab === 'history') void history(null); }, [on, tab, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = tickets.data?.active ?? [];
  const { ours, food } = splitShops(shops.data?.chats ?? []);
  const waiting = people.filter(t => t.waiting).length, waitingShop = waitingShops(shops.data?.chats ?? []);
  const rows = tab === 'customers' ? people.map(t => t.id) : tab === 'shops' ? [...ours, ...food].map(c => c.id) : (old?.items ?? []).map(t => t.id);
  const cur = sel[tab];
  const pick = (id: string): void => setSel(x => ({ ...x, [tab]: id }));
  useKeys(on, (e, typing) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || (typing && !e.altKey) || e.ctrlKey || !rows.length) return;
    e.preventDefault();
    const i = rows.indexOf(cur ?? '');
    pick(rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!);
  });
  const free = s.restaurants.filter(r => r.isActive).sort((a, b) => a.name.localeCompare(b.name));
  const start = (id: string): void => pick(ours.find(c => c.restaurantId === id && !c.orderCode)?.id ?? `new:${id}`);
  const ticket = (t: TicketRow): JSX.Element => <Row key={t.id} name={t.customerName ?? 'Ismi yozilmagan'} text={ticketPreview(t)} at={t.lastAt} count={t.unanswered} on={cur === t.id} onPick={() => pick(t.id)} />;
  const chat = (c: ShopChatRow): JSX.Element => <Row key={c.id} name={c.restaurantName} text={c.callWaiting ? 'Qönğiroq söradi' : c.lastFrom === 'ADMIN' ? `Siz: ${c.lastText}` : c.lastText} at={c.lastAt} count={c.kind === 'DS' ? Math.max(c.unread, Number(c.callWaiting)) : 0} call={c.callWaiting} on={cur === c.id} onPick={() => pick(c.id)} />;
  const failed = tab === 'shops' ? shops.error : tab === 'customers' ? tickets.error : null;
  return (
    <section className="page chats" hidden={!on} aria-label="Çatlar">
      <div className="talks">
        <div className="tabs2" role="tablist">{([['customers', 'Mijozlar', waiting], ['shops', 'Restoranlar', waitingShop], ['history', 'Tarix', 0]] as const).map(([k, t, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}{n > 0 && ` ${n}`}</button>)}</div>
        {tab === 'history' && <label className="field"><Icon n="search" s={17} /><input aria-label="Tarixdan qidiriş" placeholder="Ism, kod yoki yozuvdagi söz" value={q} onChange={e => setQ(e.target.value)} /></label>}
        {tab === 'shops' && <Pick label="Restoranga yoziş" icon="plus" value="" list={[['', 'Restoranga yoziş'], ...free.map(r => [r.id, r.name] as const)]} onPick={v => { if (v) start(v); }} />}
        <div className="scroll">
          {failed && <p className="empty">{failed}</p>}
          {tab === 'customers' && (people.length ? people.map(ticket) : tickets.data && <p className="empty"><b>Javob kutayotgan mijoz yöq</b>Yangi murojaat şu yerda çiqadi.</p>)}
          {tab === 'shops' && <>{ours.map(chat)}{shops.data && !ours.length && <p className="empty"><b>Restoranlar yozmagan</b>Yuqoridan restoranni tanlab, birinçi bölib yozişingiz mumkin.</p>}{food.length > 0 && <h2>Mijozlar taom haqida yozgan</h2>}{food.map(chat)}</>}
          {tab === 'history' && <>{(old?.items ?? []).map(ticket)}{old && !old.items.length && <p className="empty">Topilmadi.</p>}{old?.next && <button type="button" className="btn wide" onClick={() => void history(old.next)}>Yana körsatiş</button>}</>}
        </div>
      </div>
      {!cur ? <p className="empty mid wide2"><b>Suhbatni tanlang</b>↑ ↓ bilan yuriş mumkin.</p>
        : tab === 'shops' ? <Shop key={cur} id={cur} p={p} box={box} drafts={drafts} reload={reload} />
          : <Ticket key={cur} id={cur} p={p} box={box} drafts={drafts} reload={reload} onMoved={() => { setSel(x => ({ ...x, customers: cur })); setTab('customers'); }} />}
    </section>
  );
}
