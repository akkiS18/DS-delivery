import { useState } from 'react';
import { clean, removalText, taxiText, type Company, type RemovalPlan, type TaxiProblem, type TaxiProblemDetail } from '../core/control';
import { stamp } from '../core/format';
import type { CouriersProps } from './Couriers';
import { Chips, Dialog, Dot, Field, Head, MAYBE_MADE, Old, SecretDialog, useSend, type Kit, type Secret } from './ctlParts';
import { Icon } from './icons';
import { Empty } from './moneyParts';
import { usePoll } from './parts';

const secretOf = (r: { name: string; login: string; password: string }): Secret => ({
  title: `${r.name}: DS Taksi ilovasiga kiriş`, rows: [['Login', r.login], ['Parol', r.password]], copy: `DS Taksi\nLogin: ${r.login}\nParol: ${r.password}`, note: 'Parol faqat hozir körinadi, tizim uni saqlamaydi. Operatorga özingiz yuboring.',
});

/** Removing a restaurant or a taxi company: the server first says what is possible, then the button names exactly that. */
export function RemoveDialog({ k, base, name, taxi = false, reload, onClose }: { k: Kit; base: string; name: string; taxi?: boolean; reload: () => Promise<unknown>; onClose: () => void }): JSX.Element {
  const q = usePoll<{ plan: RemovalPlan }>(x => k.store.api.get(x), `${base}/removal`, 0, true);
  const act = useSend(k.store, async () => { await Promise.all([q.reload(), reload()]); });
  const plan = q.data?.plan, t = plan && removalText(plan, taxi);
  const go = (): void => void act.send<{ result: string }>('POST', `${base}/remove`, { expected: plan!.result }, r => { k.say(r.result === 'DELETED' ? `${name} öçirildi` : `${name} arxivlandi`); onClose(); });
  return <Dialog title={t ? `${name} ${t.title}` : name} text={t?.text ?? q.error ?? 'Tekşirilmoqda…'} go={t?.go ?? undefined} danger busy={act.busy} error={act.error} onGo={t?.go ? go : undefined} onClose={onClose} />;
}

export function Taxi({ p, bar }: { p: CouriersProps; bar: (right?: JSX.Element) => JSX.Element }): JSX.Element {
  const q = usePoll<{ companies: Company[] }>(x => p.store.api.get(x), '/taxi/companies', 30_000, p.on), bad = usePoll<{ problems: TaxiProblem[] }>(x => p.store.api.get(x), '/taxi/problems', 15_000, p.on);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [ask, setAsk] = useState<{ c: Company; what: 'password' | 'remove' } | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);
  const act = useSend(p.store, q.reload);
  const problems = bad.data?.problems ?? [], now = problems.find(x => x.id === sel) ?? problems[0] ?? null;
  return <>
    {bar(<><Old error={q.data ? q.error ?? bad.error : null} /><button type="button" className="btn small" onClick={() => { act.clear(); setName(''); setAdding(true); }}><Icon n="plus" s={18} />Kompaniya qöşiş</button></>)}
    <div className="split">
      <div className="stack">
        <div className="grid taxi1" role="table" aria-label="Taksi kompaniyalari"><div className="tr head" role="row">{['Kompaniya', 'Login', 'Aloqa', ''].map((t, i) => <span key={i} role="columnheader">{t}</span>)}</div>
          <div className="scroll">{q.data?.companies.map(c => <div key={c.id} className="tr" role="row"><b role="cell">{c.name}</b><span role="cell" className="sel">{c.login ?? 'yöq'}</span>
            <span role="cell"><Dot tone={!c.isActive ? 'grey' : c.reachable ? 'green' : 'red'}>{!c.isActive ? 'Öçirilgan' : !c.reachable ? 'Ilova ham, Telegram ham ulanmagan' : c.operatorLinked ? 'Telegram ulangan' : 'Ilovadan kirgan'}</Dot></span>
            <span role="cell" className="acts"><button type="button" className="btn small" onClick={() => { act.clear(); setAsk({ c, what: 'password' }); }}>{c.login ? 'Yangi parol' : 'Login beriş'}</button><button type="button" className="btn small square reddish" aria-label={`${c.name}: olib taşlaş`} title="Olib taşlaş" onClick={() => setAsk({ c, what: 'remove' })}><Icon n="trash" s={17} /></button></span></div>)}
            {!q.data?.companies.length && <Empty error={q.error} wait={!q.data} title="Taksi kompaniyasi yöq" text="Qöşsangiz, dastur operator uçun login va parol beradi." />}</div></div>
        <div className="grid taxi2" role="table" aria-label="Muammoli taksi buyurtmalari"><div className="tr head" role="row">{['Muammoli buyurtma', 'Restoran', 'Kompaniya', 'Holat', 'Oxirgi özgariş'].map(t => <span key={t} role="columnheader">{t}</span>)}</div>
          <div className="scroll">{problems.map(x => <div key={x.id} className="tr" role="row" aria-selected={x === now} onClick={() => setSel(x.id)}><b role="cell">{x.orderCode}</b><span role="cell">{x.restaurantName}</span><span role="cell">{x.companyName}</span><span role="cell"><span className="chip bad">{taxiText(x.status)}</span></span><span role="cell">{stamp(x.updatedAt)}</span></div>)}
            {!problems.length && <Empty error={bad.error} wait={!bad.data} title="Muammo yöq" text="Taksi javob bermasa yoki rad etsa, buyurtma şu yerda turadi." />}</div></div>
      </div>
      {now ? <Problem key={now.id} p={p} id={now.id} code={now.orderCode} reload={bad.reload} /> : <aside className="card"><div className="empty mid"><b>Muammoli buyurtma tanlanmagan</b></div></aside>}
    </div>
    <footer className="keys">Taksi buyurtmani olgani hali yetkazildi degani emas</footer>
    {adding && <Dialog title="Taksi kompaniyasi qöşiş" text="Operator DS Taksi ilovasiga kiradigan login va parol keyingi oynada çiqadi." go="Qöşiş" disabled={clean(name).length < 2} busy={act.busy} error={act.error} onClose={() => setAdding(false)}
      onGo={() => void act.send<{ name: string; login: string; password: string }>('POST', '/taxi/companies', { name: clean(name) }, r => { setAdding(false); setSecret(secretOf(r)); }, { NO_ANSWER: MAYBE_MADE })}><Field label="Kompaniya nomi" value={name} onChange={setName} max={60} /></Dialog>}
    {ask?.what === 'password' && <Dialog title={ask.c.login ? `${ask.c.name}: yangi parol berilsinmi?` : `${ask.c.name}: login berilsinmi?`} text={ask.c.login ? 'Eski parol işlamaydi, operator hamma telefondan çiqadi.' : 'Operator uçun login va parol tuziladi.'} go="Ha, beriş" busy={act.busy} error={act.error} onClose={() => setAsk(null)}
      onGo={() => void act.send<{ name: string; login: string; password: string }>('POST', `/taxi/companies/${ask.c.id}/password`, {}, r => { setAsk(null); setSecret(secretOf(r)); })} />}
    {ask?.what === 'remove' && <RemoveDialog k={p} base={`/taxi/companies/${ask.c.id}`} name={ask.c.name} taxi reload={q.reload} onClose={() => setAsk(null)} />}
    {secret && <SecretDialog k={p} s={secret} onDone={() => setSecret(null)} />}
  </>;
}

type Way = 'RETRY_SAME' | 'REASSIGN' | 'DRIVER_SENT';
function Problem({ p, id, code, reload }: { p: CouriersProps; id: string; code: string; reload: () => Promise<void> }): JSX.Element {
  const q = usePoll<TaxiProblemDetail>(x => p.store.api.get(x), `/taxi/problems/${id}`, 15_000, p.on);
  const [way, setWay] = useState<Way | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const act = useSend(p.store, async () => { await Promise.all([q.reload(), reload()]); });
  const d = q.data, text = note.trim();
  const open = async (): Promise<void> => { const o = await p.store.findOrder(code); if (o) p.onOrder(o, false); else p.say(`${code}: buyurtma oçilmadi`); };
  const go = (): void => void act.send<{ companyName: string }>('POST', `/taxi/problems/${id}/recover`, { action: way, ...(way === 'REASSIGN' ? { companyId: company } : {}), note: text }, r => { setWay(null); setNote(''); p.say(way === 'DRIVER_SENT' ? `${code}: haydovçi yuborilgan deb belgilandi` : `${code}: ${r.companyName}ga qayta yuborildi`); });
  return (
    <aside className="card" aria-label={`Taksi muammosi ${code}`}>
      <Head><span className="what sel"><b>{code}</b><span>{d?.restaurantName ?? ''}</span></span><button type="button" className="btn small" onClick={() => void open()}>Buyurtma</button></Head>
      {!d ? <div className="empty mid"><b>{q.status === 404 ? 'Hal bölgan' : q.error ?? 'Yuklanmoqda…'}</b></div> : <div className="scroll">
        <div><div className="fact"><span>Manzil</span><b>{d.addressText}</b></div><div className="fact"><span>Kompaniya</span><b>{d.companyName}</b></div><div className="fact"><span>Holat</span><b>{taxiText(d.status)}, {d.attemptNo}-uriniş</b></div></div>
        {d.history.length > 1 && <div><h3>Urinişlar</h3>{d.history.map(h => <div key={h.attemptNo} className="fact"><span>{h.attemptNo}. {h.companyName}</span><b>{taxiText(h.status)}</b></div>)}</div>}
        {!d.open ? <div className="note plain"><b>Bu buyurtma yopilgan</b>Endi heç narsa qiliş şart emas.</div> : <>
          <span className="lab">Nima qilamiz</span>
          <Chips<Way> label="Nima qilamiz" list={[['RETRY_SAME', 'Öziga qayta yuboriş'], ...(d.companies.length ? [['REASSIGN', 'Boşqa kompaniyaga'] as const] : []), ['DRIVER_SENT', 'Haydovçi çiqqan']]} value={way} onPick={setWay} />
          {way === 'REASSIGN' && <Chips label="Kompaniya" list={d.companies.map(c => [c.id, c.name] as const)} value={company} onPick={setCompany} />}
          {way && <label className="fld"><span>Nima gaplaşildi</span><textarea rows={3} maxLength={300} value={note} placeholder="Masalan: dispetçer bilan gaplaşdim" onChange={e => setNote(e.target.value)} /><small>{text.length < 10 ? 'Kamida 10 ta belgi' : ''}</small></label>}</>}
      </div>}
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      {d?.open && way && <button type="button" className="btn primary wide" disabled={act.busy || text.length < 10 || (way === 'REASSIGN' && !company)} onClick={go}>{act.busy ? 'Kuting…' : way === 'DRIVER_SENT' ? 'Haydovçi çiqqan deb belgilaş' : 'Qayta yuboriş'}</button>}
    </aside>
  );
}
