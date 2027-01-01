import { useEffect, useState } from 'react';
import {
  CASH_LIMIT_MAX, dsShare, KM_MIN, KM_RATE, kmFare, kmText, rangeText, SHARE_MAX, SURGE_PERCENTS, SURGE_REASONS, SURGE_TERMS, surged, surgeSeen, surgeUntil, typedKm, typedSom, within,
  type CourierSettings, type KmTariff, type Surge,
} from '../core/control';
import { num, som, stamp } from '../core/format';
import { Chips, Field, Old, Switch, useAsk, useSend, type Kit } from './ctlParts';
import { Icon } from './icons';
import { Empty } from './moneyParts';
import { usePoll } from './parts';

const KM = [1, 2, 3, 4, 5, 7, 10];

/** What the way costs: the tariff by road kilometres, the temporary rise, and what both mean for a distance. */
export function Prices({ k, bar, onZones }: { k: Kit; bar: (right?: JSX.Element) => JSX.Element; onZones: () => void }): JSX.Element {
  const t = usePoll<{ tariff: KmTariff }>(x => k.store.api.get(x), '/km-tariff', 30_000, k.on), s = usePoll<{ surge: Surge | null }>(x => k.store.api.get(x), '/delivery-surge', 30_000, k.on), c = usePoll<{ settings: CourierSettings }>(x => k.store.api.get(x), '/courier-settings', 30_000, k.on);
  const tariff = t.data?.tariff, set = c.data?.settings;
  if (!tariff || !set || !s.data) return <>{bar()}<div className="grid"><Empty error={t.error ?? c.error ?? s.error} wait title="" text="" /></div></>;
  return <>
    {bar(<><Old error={t.error ?? s.error ?? c.error} /><button type="button" className="btn small" onClick={onZones}><Icon n="map" s={17} />Markaz çegarasi</button></>)}
    <div className="split prices">
      <SurgeCard k={k} surge={s.data.surge} tariff={tariff} reload={s.reload} />
      <TariffCard key={JSON.stringify([tariff, set.sharePercent, set.defaultCashLimitSom])} k={k} tariff={tariff} set={set} surge={s.data.surge} reload={async () => { await Promise.all([t.reload(), c.reload()]); }} />
    </div>
    <footer className="keys">Yetkaziş haqi restorandan mijozgaça bölgan maşina yöli böyiça hisoblanadi</footer>
  </>;
}

function SurgeCard({ k, surge, tariff, reload }: { k: Kit; surge: Surge | null; tariff: KmTariff; reload: () => Promise<void> }): JSX.Element {
  const [percent, setPercent] = useState<number | null>(surge?.percent ?? 20);
  const [reason, setReason] = useState<string>(surge?.reason ?? 'LOAD');
  const [term, setTerm] = useState<string>('3H');
  useEffect(() => { if (surge) { setPercent(surge.percent); setReason(surge.reason); } }, [surge?.since]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useSend(k.store, reload), a = useAsk(k, reload);
  const before = kmFare(3200, tariff.insideSom, tariff.minSom), after = surged(before, percent ?? 0);
  return (
    <div className="card" aria-label="Narxni vaqtinça oşiriş">
      <Head2 title="Narxni vaqtinça oşiriş" text={surge ? `Hozir +${surge.percent}%, ${surgeUntil(surge)}. ${stamp(surge.since)} da yoqilgan` : 'Hozir narx odatdagidek'} chip={surge ? 'Yoqilgan' : null} />
      {!tariff.enabled && <div className="note"><b>Avval km böyiça narxni yoqing</b>Oşiriş faqat kuryerning km narxiga qöşiladi.</div>}
      <span className="lab">Qança oşsin</span><Chips label="Qança oşsin" list={SURGE_PERCENTS.map(n => [n, `+${n}%`] as const)} value={percent} onPick={setPercent} />
      <span className="lab">Sababi, mijoz körib turadi</span><Chips label="Sababi" list={SURGE_REASONS} value={reason} onPick={setReason} />
      <span className="lab">Qaçongaça</span><Chips label="Qaçongaça" list={SURGE_TERMS} value={term} onPick={setTerm} />
      <div className="seen"><span className="lab">Mijoz şunday köradi</span><div><Icon n="bolt" s={18} /><span className="what"><b>{surgeSeen(reason)}</b><span>Yetkaziş, 3,2 km: <s>{num(before)}</s> <b>{som(after)}</b></span></span></div></div>
      <span className="gap" />
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="row">{surge && <button type="button" className="btn reddish" onClick={() => a.ask({ title: 'Oşirişni öçirasizmi?', text: 'Yangi buyurtmalarda narx darhol odatdagiga qaytadi.', go: 'Ha, öçiraman', done: 'Narx odatdagiga qaytdi', call: ['PUT', '/delivery-surge', { surge: null }] })}>Öçiriş</button>}
        <button type="button" className="btn primary grow" disabled={!tariff.enabled || percent === null || act.busy} onClick={() => void act.send('PUT', '/delivery-surge', { surge: { percent, reason, term } }, () => k.say(`Narx +${percent}% oşirildi`))}>{act.busy ? 'Kuting…' : surge ? 'Yangisini qöyiş' : `+${percent}% oşiriş`}</button></div>
      {a.node}
    </div>
  );
}
const Head2 = ({ title, text, chip }: { title: string; text: string; chip: string | null }): JSX.Element => <header><span className="what sel"><b>{title}</b><span>{text}</span></span>{chip && <span className="chip warnc">{chip}</span>}</header>;

function TariffCard({ k, tariff, set, surge, reload }: { k: Kit; tariff: KmTariff; set: CourierSettings; surge: Surge | null; reload: () => Promise<void> }): JSX.Element {
  const [inside, setInside] = useState(num(tariff.insideSom));
  const [outside, setOutside] = useState(num(tariff.outsideSom));
  const [min, setMin] = useState(num(tariff.minSom));
  const [far, setFar] = useState(tariff.courierMaxM ? kmText(tariff.courierMaxM) : '');
  const [share, setShare] = useState(String(set.sharePercent));
  const [cash, setCash] = useState(num(set.defaultCashLimitSom));
  const act = useSend(k.store, reload), a = useAsk(k, reload);
  const n = { in: typedSom(inside), out: typedSom(outside), min: typedSom(min), share: typedSom(share), cash: typedSom(cash), far: typedKm(far) };
  const bad = { in: !within(n.in, KM_RATE), out: !within(n.out, KM_RATE), min: !within(n.min, KM_MIN), share: !within(n.share, [0, SHARE_MAX]), cash: !within(n.cash, [0, CASH_LIMIT_MAX]), far: n.far === null };
  const wrong = Object.values(bad).some(Boolean);
  const t = { ...(n.in !== tariff.insideSom ? { insideSom: n.in } : {}), ...(n.out !== tariff.outsideSom ? { outsideSom: n.out } : {}), ...(n.min !== tariff.minSom ? { minSom: n.min } : {}), ...(n.far !== tariff.courierMaxM ? { courierMaxM: n.far } : {}) };
  const c = { ...(n.share !== set.sharePercent ? { sharePercent: n.share } : {}), ...(n.cash !== set.defaultCashLimitSom ? { defaultCashLimitSom: n.cash } : {}) };
  const changed = Object.keys(t).length + Object.keys(c).length > 0;
  const save = async (): Promise<void> => {
    if (Object.keys(t).length && !await act.send('PUT', '/km-tariff', t, () => { if (!Object.keys(c).length) k.say('Tarif saqlandi'); })) return;
    if (Object.keys(c).length) await act.send('PUT', '/courier-settings', c, () => k.say('Saqlandi'));
  };
  const up = surge?.percent ?? 0, price = (km: number, per: number | null): number => surged(kmFare(km * 1000, per ?? 0, n.min || 0), up);
  return (
    <div className="card tariff" aria-label="Km narxi">
      <header><span className="what sel"><b>Km böyiça narx</b><span>{tariff.enabled ? `Markazda ${num(tariff.insideSom)}, taşqarida ${num(tariff.outsideSom)} söm har km` : 'Öçiq: yetkaziş taksi narxida hisoblanadi'}</span></span>
        <Switch label="Km böyiça narx" on={tariff.enabled} onFlip={on => a.ask({ title: on ? 'Km böyiça narxni yoqasizmi?' : 'Km böyiça narxni öçirasizmi?', text: on ? `Mijoz yetkaziş haqini yöl uzunligiga qarab tölaydi, eng kami ${som(tariff.minSom)}.` : 'Yetkaziş haqi taksi narxidan olinadi. Ortiqça yuklama ham işlamay qoladi.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', danger: !on, done: on ? 'Km narxi yoqildi' : 'Km narxi öçirildi', call: ['PUT', '/km-tariff', { enabled: on }] })} /></header>
      <div className="three"><Field label="Markaz içida, 1 km" unit="söm" value={inside} onChange={setInside} max={9} error={bad.in ? rangeText(KM_RATE) : null} /><Field label="Markazdan taşqarida, 1 km" unit="söm" value={outside} onChange={setOutside} max={9} error={bad.out ? rangeText(KM_RATE) : null} /><Field label="Eng kam haq" unit="söm" value={min} onChange={setMin} max={9} error={bad.min ? rangeText(KM_MIN) : null} />
        <Field label="DS uluşi" unit="%" value={share} onChange={setShare} max={2} error={bad.share ? '0 dan 50 gaça' : null} /><Field label="Kuryer köpi bilan boradi" unit="km" value={far} onChange={setFar} max={6} error={bad.far ? '0,5 dan 100 km gaça' : null} hint="Böş bölsa, çegara yöq" /><Field label="Naqd çegarasi, umumiy" unit="söm" value={cash} onChange={setCash} max={12} error={bad.cash ? rangeText([0, CASH_LIMIT_MAX]) : null} /></div>
      <div className="grid kmt" role="table" aria-label="Masofa böyiça narxlar"><div className="tr head" role="row">{['Yöl', 'Markaz içida', 'Kuryerga', 'Taşqarida', 'Kuryerga'].map((x, i) => <span key={i} role="columnheader">{x}</span>)}</div>
        <div className="scroll">{KM.map(km => { const i = price(km, n.in), o = price(km, n.out), off = wrong, sh = (x: number): string => num(x - dsShare(x, n.share || 0)); return <div key={km} className="tr" role="row"><b role="cell">{km} km</b><b role="cell">{off ? '' : num(i)}</b><span role="cell">{off ? '' : sh(i)}</span><b role="cell">{off ? '' : num(o)}</b><span role="cell">{off ? '' : sh(o)}</span></div>; })}</div></div>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="row"><span className="hintline">{up ? `Jadvalga +${up}% oşiriş qöşilgan` : changed ? 'Jadval yozganingiz böyiça hisoblandi' : 'Jadvaldagi summalar sömda'}</span><span className="gap" /><button type="button" className="btn primary" disabled={!changed || wrong || act.busy} onClick={() => void save()}>{act.busy ? 'Kuting…' : 'Tarifni saqlaş'}</button></div>
      {a.node}
    </div>
  );
}
