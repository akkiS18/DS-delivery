import { useState } from 'react';
import { stamp, waitClock } from '../core/format';
import { ageNow, splitOrders } from '../core/problems';
import { finishedLine, roadOf } from '../core/road';
import { moneyTarget } from '../core/money';
import type { State, Store } from '../core/store';
import type { Order, Problem } from '../core/types';
import { Icon, type IconName } from './icons';
import { Kbd } from './parts';

const MODE: Record<string, [IconName, string]> = { TAXI: ['car', 'Taksi'], COURIER: ['bag', 'DS kuryer'], SELF: ['walk', 'Restoran yetkazadi'], PICKUP: ['walk', 'Mijoz özi oladi'] };

function Row({ o, sel, problem, at, now, onPick }: { o: Order; sel: boolean; problem: Problem | null; at: number; now: number; onPick: () => void }): JSX.Element {
  const age = problem ? ageNow(problem, at, now) : null;
  const road = roadOf(o, problem?.kind ?? null, age, now);
  const done = o.stage !== 'IN_PROGRESS';
  const [icon, mode] = MODE[o.delivery.mode] ?? ['bag', o.delivery.mode];
  return (
    <button type="button" className="order" data-code={o.code} data-urgent={Boolean(problem)} aria-current={sel} onClick={onPick}>
      <span className="time">{done ? <Icon n={o.stage === 'DELIVERED' ? 'check' : 'x'} s={20} /> : problem && age !== null && age < 3600 ? waitClock(age) : <>{road?.figure || '—'}<small>{road?.unit}</small></>}</span>
      <span className="what"><b>{o.restaurantName}</b><span>{done ? finishedLine(o) : road?.title ?? o.status}</span></span>
      <span className="end"><span>{o.code}</span><span title={mode}><Icon n={icon} s={17} /></span></span>
    </button>
  );
}

/** A problem that belongs to no order on the screen: money, cards, tickets, an app that went silent. */
function Other({ p, store, say, onChat, onMoney }: { p: Problem; store: Store; say: (t: string) => void; onChat: (id: string) => void; onMoney: (key: string) => void }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ticket = p.kind === 'SUPPORT_TICKET' ? p.key.slice(p.key.indexOf(':') + 1) : null;
  const money = moneyTarget(p.key) !== null;
  const run = async (job: Promise<string | null>): Promise<void> => { setBusy(true); const err = await job; setBusy(false); if (err) say(err); };
  return (
    <div className="other" data-red={p.severity === 'CRITICAL' && !p.acked}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="warn" s={18} /><span className="what"><b>{p.title}</b><span>{[p.restaurant?.name, p.detail].filter(Boolean).join(' · ')}</span></span></button>
      {open && <div className="more">
        <p>{[p.restaurant?.name, p.detail].filter(Boolean).join(' · ')}{p.since ? `. ${stamp(p.since)} dan beri.` : ''}{p.resolvable || ticket || money ? '' : ' Buni hozirça telefondagi DS Adminda hal qilasiz.'}</p>
        <div className="row">
          {ticket && <button type="button" className="btn small" onClick={() => onChat(ticket)}>Çatni oçiş</button>}
          {money && <button type="button" className="btn small" onClick={() => onMoney(p.key)}>Pul bölimida hal qiliş</button>}
          {!p.acked && <button type="button" className="btn small" disabled={busy} onClick={() => void run(store.ack(p.key))}>Kördim</button>}
          {p.resolvable && <button type="button" className="btn small" disabled={busy} onClick={() => void run(store.resolve(p.key))}>Hal qilindi</button>}
        </div>
      </div>}
    </div>
  );
}

export type ListTab = 'active' | 'closed';
/** The rows in the order they stand on the screen: the arrow keys walk the same list. */
export function visibleOrders(s: State, tab: ListTab): Order[] {
  if (tab === 'closed') return (s.today?.list ?? []).filter(o => o.stage !== 'IN_PROGRESS');
  const { urgent, running } = splitOrders(s.today?.active ?? [], s.merged);
  return [...urgent, ...running];
}

export function OrderList({ store, s, tab, sel, now, onTab, onPick, say, onChat, onMoney }: {
  store: Store; s: State; tab: ListTab; sel: string | null; now: number; onTab: (t: ListTab) => void; onPick: (code: string) => void; say: (t: string) => void; onChat: (ticketId: string) => void; onMoney: (problemKey: string) => void;
}): JSX.Element {
  const closed = visibleOrders(s, 'closed');
  const { urgent, running } = splitOrders(s.today?.active ?? [], s.merged);
  const top = (o: Order): Problem | null => (s.merged.byOrder.get(o.code) ?? []).find(p => !p.acked) ?? null;
  const rows = (list: Order[]): JSX.Element[] => list.map(o => <Row key={o.code} o={o} sel={o.code === sel} problem={o.stage === 'IN_PROGRESS' ? top(o) : null} at={s.attentionAt} now={now} onPick={() => onPick(o.code)} />);
  const rest = s.merged.rest;
  return (
    <section className="orders float" aria-label="Buyurtmalar">
      <div className="tabs2" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => onTab('active')}>Faol {s.today?.active.length ?? ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'closed'} onClick={() => onTab('closed')}>Yopilgan {s.today ? closed.length : ''}</button>
      </div>
      <div className="scroll">
        {!s.today ? <div className="wait" aria-label="Yuklanmoqda">{[0, 1, 2, 3].map(i => <i key={i} />)}</div>
          : tab === 'closed' ? (closed.length ? rows(closed) : <p className="empty">Bugun hali yopilgan buyurtma yöq.</p>) : <>
            {urgent.length > 0 && <h2 className="red"><Icon n="bell" s={17} />Şoşilinç</h2>}
            {rows(urgent)}
            {running.length > 0 && <h2><span>Jarayonda</span><small>eng köp kutgani tepada</small></h2>}
            {rows(running)}
            {urgent.length + running.length === 0 && <p className="empty"><b>Faol buyurtma yöq</b>Yangi buyurtma tuşsa, şu yerda va xaritada körinadi.</p>}
            {rest.length > 0 && <h2><span>Boşqa işlar</span><small>{rest.length} ta</small></h2>}
            {rest.map(p => <Other key={p.key} p={p} store={store} say={say} onChat={onChat} onMoney={onMoney} />)}
          </>}
      </div>
      <footer><Kbd>↑↓</Kbd> tanlaş <Kbd>Enter</Kbd> oçiş <Kbd>Esc</Kbd> yopiş</footer>
    </section>
  );
}
