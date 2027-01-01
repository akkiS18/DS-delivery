import { useEffect, useState } from 'react';
import { som } from '../core/format';
import { nextTask, PAYOUT_DAYS, tasksOf, type Answers, type CardRow, type MoneyTab, type Task } from '../core/money';
import type { State } from '../core/store';
import { Icon, type IconName } from './icons';
import { CardsTab, CouriersTab } from './MoneyCards';
import { CommissionTab, RefundDetail, RefundsTab, ReviewDetail, SettleDetail, StaleDetail } from './MoneyIn';
import { PayDetail, PayHistory } from './MoneyPay';
import { Empty, type MoneyKit } from './moneyParts';
import { useKeys, usePoll } from './parts';

const EVERY = 60_000;
const ICON: Record<Task['kind'], IconName> = { STALE: 'warn', REFUND: 'undo', REVIEW: 'card', CHANGED: 'warn', PAY: 'shop', GET: 'shop' };
const ACTIONS = ['REFUNDED', 'NOT_OURS', 'ORDER_RESOLVED', 'OTHER'];

function Queue({ k, tasks, sel, onPick, onGone, wait, error, actions }: { k: MoneyKit; tasks: Task[]; sel: string | null; onPick: (key: string) => void; onGone: (key: string) => void; wait: boolean; error: string | null; actions: string[] }): JSX.Element {
  const now = tasks.find(t => t.key === sel) ?? tasks[0] ?? null;
  const pay = tasks.filter(t => t.group === 'PAY'), get = tasks.filter(t => t.group === 'GET'), first = tasks.filter(t => t.group === 'FIRST');
  const sum = (l: Task[]): string => som(l.reduce((n, t) => n + t.som, 0));
  useKeys(k.on, (e, typing) => {
    if (typing || !tasks.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const next = tasks[Math.max(0, Math.min(tasks.length - 1, tasks.indexOf(now!) + (e.key === 'ArrowDown' ? 1 : -1)))]!;
    onPick(next.key); document.querySelector(`.task[data-key="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: 'nearest' });
  });
  const done = (): void => { if (now) onGone(now.key); };
  return (
    <div className="queue">
      <nav className="card tasks scroll" aria-label="Navbat">
        {([['Avval şular', `${first.length} ta`, first], ['Siz ötkazasiz', sum(pay), pay], ['Sizga ötkazadi', sum(get), get]] as const).map(([title, right, list], i) => list.length > 0 && <div key={title}><h2 className={i === 0 ? 'bad' : ''}><span>{title}</span>{right}</h2>
          {list.map(t => <button key={t.key} type="button" className="task" data-key={t.key} data-red={i === 0} aria-current={t === now} onClick={() => onPick(t.key)}>{i === 0 && <span className="mark"><Icon n={ICON[t.kind]} s={17} /></span>}<span className="what"><b>{t.title}</b><span>{t.hint}</span></span><b>{som(t.som).replace('\u00a0söm', '')}</b></button>)}</div>)}
        {!tasks.length && <Empty error={error} wait={wait} title="Hammasi hisoblangan" text="Yangi ötkazma, qaytariş yoki noma’lum pul çiqsa, şu yerda körinadi." />}
      </nav>
      {!now ? <section className="card"><p className="empty mid">{wait || error ? '' : 'Bugunça iş yöq.'}</p></section>
        : now.kind === 'PAY' || now.kind === 'CHANGED' ? <PayDetail key={now.key} k={k} date={now.date} row={now.row} onDone={done} />
          : now.kind === 'REFUND' ? <RefundDetail key={now.key} k={k} x={now.refund} onDone={done} />
            : now.kind === 'REVIEW' ? <ReviewDetail key={now.key} k={k} x={now.review} actions={actions} onDone={done} />
              : now.kind === 'GET' ? <SettleDetail key={now.key} k={k} x={now.statement} onDone={done} /> : now.kind === 'STALE' ? <StaleDetail key={now.key} k={k} x={now.stale} /> : null}
    </div>
  );
}

export function Money({ store, s, on, target, say, onCall, onOrder, onTicket }: Pick<MoneyKit, 'store' | 'on' | 'say' | 'onCall' | 'onOrder' | 'onTicket'> & { s: State; target: { tab: MoneyTab; key: string | null; n: number } | null }): JSX.Element {
  const [tab, setTab] = useState<MoneyTab>('queue');
  const [sel, setSel] = useState<string | null>(null);
  /** Done a moment ago: out of the list before the server's new answer comes. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { if (target) { setTab(target.tab); if (target.key) setSel(target.key); } }, [target]);
  const get = <T,>(p: string): ReturnType<typeof store.api.get<T>> => store.api.get<T>(p);
  const money = usePoll<NonNullable<Answers['money']>>(get, '/money', EVERY, on), payouts = usePoll<NonNullable<Answers['payouts']>>(get, `/payouts?days=${PAYOUT_DAYS}`, EVERY, on);
  const refunds = usePoll<NonNullable<Answers['refunds']>>(get, '/refunds', EVERY, on), commission = usePoll<NonNullable<Answers['commission']>>(get, '/commission', EVERY, on);
  const cards = usePoll<{ cards: CardRow[] }>(get, '/cards', EVERY, on);
  const all = [money, payouts, refunds, commission];
  const reload = async (): Promise<void> => { await Promise.all([...all, cards].map(x => x.reload())); setGone(new Set()); };
  const tasks = tasksOf({ money: money.data, payouts: payouts.data, refunds: refunds.data, commission: commission.data }).filter(t => !gone.has(t.key));
  const error = all.find(x => x.error)?.error ?? null, wait = all.some(x => !x.data);
  const send = (refunds.data?.open ?? []).filter(r => r.canSend).length, pending = (cards.data?.cards ?? []).filter(c => c.status === 'PENDING').length;
  const tabs: Array<[MoneyTab, string, number]> = [['queue', 'Navbat', tasks.length], ['history', 'Ötkazmalar tarixi', 0], ['refunds', 'Qaytarişlar', send], ['commission', 'Komissiya', 0], ['cards', 'Kartalar', pending], ['couriers', 'Kuryerlar puli', 0]];
  const k: MoneyKit = { store, on, say, onCall, onOrder, onTicket, reload, bar: right => (
    <header className="bar"><h1>Pul</h1><div className="tabs2" role="tablist" aria-label="Pul bölimlari">{tabs.map(([v, t, n]) => <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>{t}{n > 0 && ` ${n}`}</button>)}</div>
      {error && !wait && <span className="hintline bad">{error}</span>}<span className="gap" />{right}</header>) };
  return (
    <section className="page table money" hidden={!on} aria-label="Pul">
      {tab === 'queue' ? <>{k.bar()}<Queue k={k} tasks={tasks} sel={sel} onPick={setSel} wait={wait} error={error} actions={money.data?.actions.map(a => a.action) ?? ACTIONS} onGone={key => { setSel(nextTask(tasks, key)); setGone(g => new Set([...g, key])); }} />
        <footer className="keys"><kbd>↑↓</kbd> keyingi iş <kbd>Enter</kbd> belgilaş, ikki marta bosiladi <kbd>Esc</kbd> orqaga<span className="gap" />{(payouts.data?.inProgress.length ?? 0) > 0 && `Hali yölda, hisobga kirmagan: ${som(payouts.data!.inProgress.reduce((n, x) => n + x.amountSom, 0))}`}</footer></>
        : tab === 'history' ? <PayHistory k={k} s={s} /> : tab === 'refunds' ? <RefundsTab k={k} data={refunds.data} error={refunds.error} />
          : tab === 'commission' ? <CommissionTab k={k} data={commission.data?.statements ?? null} error={commission.error} /> : tab === 'cards' ? <CardsTab k={k} cards={cards.data?.cards ?? null} error={cards.error} /> : <CouriersTab k={k} />}
    </section>
  );
}
