import { useState } from 'react';
import { clock, dayOf, num, phoneText, som, stamp } from '../core/format';
import { commissionCsv, digits, eventText, groupCard, noteOk, referenceOk, REFUND_TEXT, refundsCsv, refundSom, REVIEW_TEXT, settleNote, type Refund, type RefundFull, type Refunds, type Review, type Stale, type Statement, type Way } from '../core/money';
import { Icon } from './icons';
import { CopyBox, Empty, openOrder, saveFile, Sure, Tile, useAct, type MoneyKit } from './moneyParts';
import { Kbd, useEsc, useKeys, usePoll } from './parts';

export function StaleDetail({ k, x }: { k: MoneyKit; x: Stale }): JSX.Element {
  return (
    <section className="card task-card" aria-label="Tasdiqlanmagan tölov">
      <header><span className="what"><h2>{x.restaurantName}: pul keldi, tasdiq yöq</h2><span>{x.orderCode ? `Buyurtma ${x.orderCode}, ` : ''}{stamp(x.matchedAt)} dan beri</span></span></header>
      <strong className="bigsum">{som(x.amountSom)}</strong>
      <div className="note red"><b>Taom pişirilmayapti</b>Mijoz tölagan, restoran hali tasdiqlamagan. Restoranga qönğiroq qiling.</div>
      <div className="row">{x.restaurantPhone && <button type="button" className="btn primary big" onClick={() => k.onCall({ name: x.restaurantName, phone: x.restaurantPhone! })}><Icon n="phone" s={18} />Restoranga qönğiroq</button>}
        {x.orderCode && <button type="button" className="btn big" onClick={() => void openOrder(k, x.orderCode!)}>Buyurtmani oçiş</button>}</div>
    </section>
  );
}

/** Money that fits no order: it is tied to one, or closed with a decision and a note. */
export function ReviewDetail({ k, x, actions, onDone }: { k: MoneyKit; x: Review; actions: string[]; onDone: () => void }): JSX.Element {
  const [pick, setPick] = useState<string | null>(x.candidates.length === 1 ? x.candidates[0]!.orderId : null);
  const [note, setNote] = useState('');
  const act = useAct(k);
  const order = x.candidates.find(c => c.orderId === pick) ?? null;
  const path = `/money/reviews/${encodeURIComponent(x.id)}`;
  const DONE = 'Bu pul allaqaçon hal qilingan.';
  const choose = (v: string): void => { setPick(v); act.clear(); };
  return (
    <section className="card task-card" aria-label="Mos kelmagan pul">
      <header><span className="what"><h2>Mos kelmagan pul</h2><span>***{x.cardLast4} kartaga {stamp(x.occurredAt)} da kelgan{x.restaurantName ? `, ${x.restaurantName}` : ''}</span></span></header>
      <strong className="bigsum">{som(x.amountSom)}</strong>
      <p className="hintline">{x.reasonText}</p>
      <div className="scroll">
        {x.candidates.length > 0 && <><h3>Şu buyurtma uçun bölişi mumkin</h3>
          <div className="places" role="radiogroup" aria-label="Buyurtma">{x.candidates.map(c => <button key={c.orderId} type="button" role="radio" aria-checked={pick === c.orderId} onClick={() => choose(c.orderId)}><Icon n="bag" s={18} /><span className="what"><b>{c.orderCode}, {c.restaurantName}, {stamp(c.createdAt)}</b><span title={`${c.items}, ${c.address}`}>{c.items}{c.address && `, ${c.address}`}</span></span></button>)}</div></>}
        <h3>{x.candidates.length ? 'Yoki boşqa qaror' : 'Bu pul bilan nima qildingiz?'}</h3>
        <div className="chips" role="radiogroup" aria-label="Qaror">{actions.map(a => <button key={a} type="button" role="radio" aria-checked={pick === a} onClick={() => choose(a)}>{REVIEW_TEXT[a] ?? a}</button>)}</div>
        {pick && !order && <textarea rows={3} maxLength={300} aria-label="Izoh" placeholder="Izoh: nima bölganini yozing (kamida 10 belgi)" value={note} disabled={act.busy} onChange={e => setNote(e.target.value)} />}
        {order?.laterOrderCode && <div className="note"><b>Mijoz keyin yana buyurtma bergan: {order.laterOrderCode}</b>Avval undan sörang: bu taom ham kerakmi?</div>}
        {order && <p className="hintline">Buyurtma tölangan bölib tiklanadi va restoranga boradi. Avval mijoz kutayotganini va restoran oçiqligini biling. <button type="button" className="link" onClick={() => void openOrder(k, order.orderCode)}>Buyurtmani oçiş</button></p>}
      </div>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      {order ? <Sure key="link" on={k.on} busy={act.busy} icon="send" text="Restoranga yuboriş" sure={`Ha, ${order.orderCode} ni tikla`} onGo={() => void act.run<{ result?: string; orderCode?: string }>(`${path}/link`, { orderId: order.orderId }, r => { k.say(r.orderCode ? `${r.orderCode} tiklandi va restoranga yuborildi` : DONE); onDone(); }, { NOT_FOUND: DONE })} />
        : <Sure key="note" on={k.on} busy={act.busy} disabled={!pick || !noteOk(note)} text="Qarorni saqlaş" sure="Ha, şunday bölgan" onGo={() => void act.run<{ result?: string }>(`${path}/handle`, { action: pick, note: note.trim() }, r => { k.say(r.result === 'HANDLED' ? 'Qaror va izoh saqlandi' : DONE); onDone(); }, { NOT_FOUND: DONE })} />}
    </section>
  );
}

const WAITING: Record<string, string> = { REQUESTED: 'Restoran hali javob bermadi. Kutib qolsa, qönğiroq qiling.', SENT: 'Mijozdan „Pul keldimi?“ deb söraldi. Javob bermasa, özingiz sörab, izoh bilan yoping.' };

/** One refund with its road: the same card in the queue and on its own tab. */
export function RefundDetail({ k, x, onDone }: { k: MoneyKit; x: Refund; onDone?: () => void }): JSX.Element {
  const path = `/refunds/${encodeURIComponent(x.id)}`;
  const d = usePoll<RefundFull>(p => k.store.api.get(p), path, 0, k.on);
  const act = useAct(k, d.reload);
  const [card, setCard] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  useEsc(k.on && closing, () => { setClosing(false); return true; });
  const f = d.data, sum = refundSom(x), who = x.customerName ?? 'Mijoz';
  return (
    <section className="card task-card" aria-label={`Qaytariş ${x.orderCode}`}>
      <header><span className="what"><h2>{who}: {som(sum)} qaytariş</h2><span>{x.orderCode}, {x.restaurantName}</span></span>
        {f?.openTicketId && <button type="button" className="btn" onClick={() => k.onTicket(f.openTicketId!)}><Icon n="chat" s={17} />Çat</button>}
        <button type="button" className="btn" onClick={() => void openOrder(k, x.orderCode)}>Buyurtma</button></header>
      <div className="twocol">
        <div className="scroll">
          {x.status === 'DISPUTED' && <div className="note red"><b>Mijoz „pul kelmadi“ dedi</b>Avval bankdan oldingi ötkazmani tekşiring.</div>}
          {!x.byPlatform && x.canSend && <div className="note"><b>Pul restoranda edi</b>Siz yuborasiz, summa restorandan uşlab qolinadi.</div>}
          {x.canSend ? <ol className="todo">
            <li><b>Mijozdan karta raqamini oling</b>{x.customerPhone && <button type="button" className="btn" onClick={() => k.onCall({ name: who, phone: x.customerPhone! })}><Icon n="phone" s={17} />{phoneText(x.customerPhone)}</button>}
              <div className="with"><input inputMode="numeric" aria-label="Mijoz kartasi" placeholder="Karta raqami" value={groupCard(card)} onChange={e => setCard(digits(e.target.value, 16))} /><button type="button" className="btn" disabled={card.length !== 16} onClick={() => { k.store.host.copy(card); k.say('Karta raqamidan nusxa olindi'); }}><Icon n="copy" s={17} />Nusxa</button></div>
              <small>Faqat nusxa oliş uçun, heç qayerda saqlanmaydi.</small></li>
            <li><b>Bank ilovasida ötkazing</b><CopyBox k={k} label="Summa" value={som(sum)} copy={String(sum)} /></li>
            <li><b>Kvitansiya raqamini yozing</b><input aria-label="Kvitansiya raqami" placeholder="Bankdagi ötkazma raqami" maxLength={64} value={ref} disabled={act.busy} onChange={e => setRef(e.target.value)} />
              <small>Keyin mijozdan pul kelgani söraladi. Ilova özi pul ötkazmaydi.</small></li></ol>
            : <p className="note plain">{WAITING[x.status] ?? (x.status === 'REJECTED' ? `Rad etildi${f?.rejectReason ? `: ${f.rejectReason}` : ''}.` : x.status === 'CONFIRMED' ? `Pul mijozga yetib borgan${f?.confirmNote ? `: ${f.confirmNote}` : ''}.` : 'Restoran javobini kutyapti.')}</p>}
          {x.canConfirm && (closing ? <div className="ask"><b>Izoh bilan yopiş</b><p>Mijoz pul kelganini özi aytgan bölsa, qaçon va qanday aytganini yozing.</p>
            <textarea autoFocus rows={3} maxLength={300} aria-label="Izoh" placeholder="Masalan: telefonda aytdi, pul keldi" value={note} disabled={act.busy} onChange={e => setNote(e.target.value)} />
            <div className="row"><button type="button" className="btn primary grow" disabled={act.busy || !noteOk(note)} onClick={() => void act.run(`${path}/confirm`, { note: note.trim() }, () => { setClosing(false); k.say(`${x.orderCode}: qaytariş yopildi`); onDone?.(); })}>{act.busy ? 'Kuting…' : 'Ha, pul yetib borgan'}</button><button type="button" className="btn" disabled={act.busy} onClick={() => setClosing(false)}>Orqaga</button></div></div>
            : <button type="button" className="btn wide" onClick={() => setClosing(true)}>Izoh bilan yopiş</button>)}
        </div>
        <div className="scroll story">
          <h3>Tarix</h3>
          <ol>{(f?.events ?? []).map((e, i) => { const [what, by] = eventText(e); return <li key={i}><b>{what}</b><span>{dayOf(e.at)}, {clock(e.at)}, {by}</span></li>; })}
            {!f && <li><span>{d.error ?? 'Yuklanmoqda…'}</span></li>}</ol>
          <div className="fact"><span>Mijoz tölagan</span><b>{som(x.paidSom)}</b></div>{x.reason && <div className="fact"><span>Sabab</span><b>{x.reason}</b></div>}
          {x.restaurantPhone && <button type="button" className="fact press" onClick={() => k.onCall({ name: x.restaurantName, phone: x.restaurantPhone! })}><span>Restoran</span><b>{phoneText(x.restaurantPhone)}</b></button>}
        </div>
      </div>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      {x.canSend && <Sure hot on={k.on} busy={act.busy} disabled={!referenceOk(ref)} text={x.status === 'DISPUTED' ? 'Qayta yubordim' : 'Qaytardim'} sure={`Ha, ${som(sum)} qaytardim`} onGo={() => void act.run(`${path}/sent`, { bankReference: ref.trim() }, () => { k.say('Qaytariş belgilandi. Mijozdan pul kelgani söraladi.'); onDone?.(); })} />}
    </section>
  );
}

export function RefundsTab({ k, data, error }: { k: MoneyKit; data: Refunds | null; error: string | null }): JSX.Element {
  const [sel, setSel] = useState<string | null>(null);
  const open = data?.open ?? [], recent = data?.recent ?? [];
  const groups: Array<[string, Refund[], boolean]> = [['Siz yuborasiz', open.filter(r => r.canSend), true], ['Javob kutilyapti', open.filter(r => !r.canSend), false], ['Yopilgan, 14 kun', recent, false]];
  const rows = groups.flatMap(g => g[1]);
  const now = rows.find(r => r.id === sel) ?? rows[0] ?? null;
  useKeys(k.on, (e, typing) => {
    if (typing || !rows.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const i = rows.indexOf(now!), next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]!;
    setSel(next.id); document.querySelector(`.task[data-key="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  });
  return <>
    {k.bar(<button type="button" className="btn small" disabled={!rows.length} onClick={() => void saveFile(k, 'DS-qaytarişlar.csv', refundsCsv(rows))}><Icon n="file" s={18} />Excel</button>)}
    <div className="queue"><nav className="card tasks scroll" aria-label="Qaytarişlar">
      {groups.map(([title, list, red]) => list.length > 0 && <div key={title}><h2 className={red ? 'bad' : ''}><span>{title}</span>{list.length} ta</h2>
        {list.map(r => <button key={r.id} type="button" className="task" data-key={r.id} data-red={red} aria-current={r === now} onClick={() => setSel(r.id)}><span className="what"><b>{r.customerName ?? 'Mijoz'}</b><span>{r.orderCode}, {red ? r.restaurantName : REFUND_TEXT[r.status] ?? r.status}</span></span><b>{num(refundSom(r))}</b></button>)}</div>)}
      {!rows.length && <Empty error={error} wait={!data} title="Qaytariş yöq" text="Mijoz pulini qaytariş söralsa, şu yerda çiqadi." />}</nav>
      {now ? <RefundDetail key={now.id} k={k} x={now} /> : <section className="card" />}</div>
    <footer className="keys"><Kbd>↑↓</Kbd> qator <Kbd>Enter</Kbd> belgilaş, ikki marta bosiladi</footer>
  </>;
}

/** What a restaurant owes from the orders whose money stayed with it. Taken whole: the server closes exactly the lines that were on the screen. */
export function SettleDetail({ k, x, onDone }: { k: MoneyKit; x: Statement; onDone?: () => void }): JSX.Element {
  const [way, setWay] = useState<Way>('CARD');
  const act = useAct(k);
  return (
    <section className="card task-card" aria-label={`${x.name}: komissiya`}>
      <header><span className="what"><h2>{x.name}</h2><span>Komissiya, {x.due.count} ta buyurtma</span></span>{x.phone && <button type="button" className="btn" onClick={() => k.onCall({ name: x.name, phone: x.phone! })}><Icon n="phone" s={17} />Restoran</button>}</header>
      <strong className="bigsum">{som(x.due.amountSom)}</strong>
      <div><div className="fact"><span>Şu hafta yiğilyapti</span><b>{som(x.current.amountSom)}</b></div>
        {x.held.count > 0 && <div className="fact"><span>Uşlab turilgan</span><b>{x.held.count} ta, {som(x.held.amountSom)}</b></div>}</div>
      {x.held.count > 0 && <p className="hintline">Uşlab turilgan buyurtmalarda oçiq murojaat bor. Murojaat yopilgaç, ular ham qarzga qöşiladi.</p>}
      {x.due.count > 0 ? <><h3>Pul qanday keldi?</h3>
        <div className="cards2" role="radiogroup" aria-label="Pul qanday keldi">{([['CARD', 'Kartaga keldi', 'Bankda körindi'], ['CASH', 'Naqd berdi', 'Qölingizga oldingiz']] as const).map(([v, a, b]) => <button key={v} type="button" role="radio" aria-checked={way === v} onClick={() => setWay(v)}><b>{a}</b><span>{b}</span></button>)}</div>
        <span className="gap" />{act.error && <div className="fail" role="alert">{act.error}</div>}
        <Sure hot on={k.on} busy={act.busy} text={`${som(x.due.amountSom)} keldi`} sure={`Ha, ${som(x.due.amountSom)} oldim`} onGo={() => void act.run<{ settlementNumber: number; amountSom: number }>(`/commission/${encodeURIComponent(x.restaurantId)}/settle`, { expectedCount: x.due.count, expectedSom: x.due.amountSom, note: settleNote(way) }, r => { k.say(`${x.name}: hisob ${r.settlementNumber} yopildi, ${som(r.amountSom)}`); onDone?.(); }, { CHANGED: 'Qarz hozirgina özgardi. Heç narsa belgilanmadi, yangi summani köring.' })} /></>
        : <p className="hintline">Hozir qarzi yöq. Şu haftaning puli hafta yopilgaç söraladi.</p>}
    </section>
  );
}

export function CommissionTab({ k, data, error }: { k: MoneyKit; data: Statement[] | null; error: string | null }): JSX.Element {
  const [sel, setSel] = useState<string | null>(null);
  const rows = [...(data ?? [])].sort((a, b) => b.due.amountSom - a.due.amountSom || b.current.amountSom - a.current.amountSom || a.name.localeCompare(b.name));
  const now = rows.find(r => r.restaurantId === sel) ?? rows[0] ?? null;
  const sum = (f: (x: Statement) => { count: number; amountSom: number }): [string, string] => [som(rows.reduce((n, x) => n + f(x).amountSom, 0)), `${rows.reduce((n, x) => n + f(x).count, 0)} ta buyurtma`];
  const due = sum(x => x.due), week = sum(x => x.current), held = sum(x => x.held);
  useKeys(k.on, (e, typing) => {
    if (typing || !rows.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault(); setSel(rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(now!) + (e.key === 'ArrowDown' ? 1 : -1)))]!.restaurantId);
  });
  return <>
    {k.bar(<button type="button" className="btn small" disabled={!rows.length} onClick={() => void saveFile(k, 'DS-komissiya.csv', commissionCsv(rows))}><Icon n="file" s={18} />Excel</button>)}
    <div className="tiles"><Tile label="Sizga berişlari kerak" value={due[0]} hint={due[1]} /><Tile label="Şu hafta yiğilyapti" value={week[0]} hint={`${week[1]}, hafta yopilgaç söraladi`} /><Tile label="Uşlab turilgan" value={held[0]} hint={`${held[1]}, murojaati oçiq`} /></div>
    <div className="split">
      <div className="grid comm" role="table" aria-label="Komissiya">
        <div className="tr head" role="row">{['Restoran', 'Buyurtma', 'Qarzi, söm', 'Şu hafta', 'Uşlab turilgan'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
        <div className="scroll">{rows.map(x => <div key={x.restaurantId} className="tr" role="row" aria-selected={x === now} onClick={() => setSel(x.restaurantId)}><b role="cell">{x.name}</b><span role="cell">{x.due.count ? `${x.due.count} ta` : ''}</span><b role="cell">{num(x.due.amountSom)}</b><span role="cell">{num(x.current.amountSom)}</span><span role="cell">{x.held.count > 0 && <span className="chip warnc">{num(x.held.amountSom)}</span>}</span></div>)}
          {!rows.length && <Empty error={error} wait={!data} title="Qarz yöq" text="Restoranlar sizga heç narsa bermasligi kerak." />}</div></div>
      {now ? <SettleDetail key={now.restaurantId} k={k} x={now} /> : <aside className="card" />}
    </div>
    <footer className="keys">Bu yerda pul restoranning özida qolgan buyurtmalar: naqd va restoran kartasi. Platforma kartasiga tuşganida komissiya ötkazmadan ayiriladi.</footer>
  </>;
}
