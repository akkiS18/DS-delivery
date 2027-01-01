import { useEffect, useRef, useState } from 'react';
import { History, insertAfter, pointStatus, round6, shapeStatus, type EditorZone } from '../../zone-editor/editor';
import { pointInPolygon, type LatLng } from '../../zone-editor/geo';
import { clean, kindText, quoteWhy, typedPoint, type Landmark, type Quote } from '../core/control';
import { fold, road, som } from '../core/format';
import type { State } from '../core/store';
import { Dialog, Field, Old, Switch, Tabs, useAsk, useSend, type Kit } from './ctlParts';
import { EditMap, type EditScene } from './editMap';
import { Icon } from './icons';
import { IconButton, useEsc, useKeys, usePoll } from './parts';

type Tab = 'zones' | 'places' | 'points' | 'quote';
interface Zone extends EditorZone { updatedAt: string }
const NEW = 'NEW';
const same = (a: readonly LatLng[], b: readonly LatLng[]): boolean => a.length === b.length && a.every((p, i) => p[0] === b[i]![0] && p[1] === b[i]![1]);

/** Zones, known places and the restaurants' points on one big map. Nothing is sent before "Saqlaş", and a half-made change is never thrown away without a question. */
export function MapEditor({ k, s, shop, onBack }: { k: Kit; s: State; shop: { id: string; n: number } | null; onBack: () => void }): JSX.Element {
  const z = usePoll<{ zones: Zone[] }>(x => k.store.api.get(x), '/courier-zones', 0, k.on), l = usePoll<{ landmarks: Landmark[]; kinds: string[] }>(x => k.store.api.get(x), '/landmarks', 0, k.on);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<EditMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [sat, setSat] = useState(false);
  const [tab, setTab] = useState<Tab>('zones');
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState('');
  const hist = useRef(new History());
  const [, redraw] = useState(0);
  const [corner, setCorner] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('OTHER');
  const [pin, setPin] = useState<LatLng | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState<LatLng | null>(null);
  const [price, setPrice] = useState<Quote | null>(null);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const zones = z.data?.zones ?? [], marks = l.data?.landmarks ?? [], shops = s.points;
  const zone = tab === 'zones' ? zones.find(x => x.id === sel) ?? null : null, mark = tab === 'places' ? marks.find(x => x.id === sel) ?? null : null, point = tab === 'points' ? shops.find(x => x.id === sel) ?? null : null;
  const reload = async (): Promise<void> => { await Promise.all([z.reload(), l.reload(), k.store.refresh()]); };
  const act = useSend(k.store, reload), ask = useAsk(k, reload);

  const pts = hist.current.points, drawing = tab === 'zones' && sel !== null, pinning = (tab === 'places' || tab === 'points') && sel !== null;
  const others = zones.filter(x => x.id !== sel), shape = drawing ? shapeStatus(pts, others) : null;
  const was: LatLng | null = mark ? [mark.lat, mark.lng] : point?.lat != null && point.lng != null ? [point.lat, point.lng] : null;
  const dirty = drawing ? (zone ? !same(pts, zone.polygon) || clean(name) !== zone.name : pts.length > 0 || clean(name) !== '') : pinning ? (sel === NEW ? pin !== null || clean(name) !== '' : Boolean(pin) !== Boolean(was) || (pin !== null && was !== null && !same([pin], [was])) || (mark !== null && (clean(name) !== mark.name || kind !== mark.kind))) : false;
  const guard = (f: () => void): void => { if (act.busy) return; if (dirty) setLeave(() => f); else f(); };

  const close = (): void => { setSel(null); setPin(null); setCorner(null); hist.current = new History(); act.clear(); };
  const choose = (t: Tab, id: string, fly = true): void => guard(() => {
    close(); setTab(t); setSel(id);
    if (t === 'zones') { const o = zones.find(x => x.id === id); hist.current = new History(o ? o.polygon.map(p => [p[0], p[1]] as LatLng) : []); setName(o?.name ?? ''); if (o && fly) map.current?.fit(o.polygon); }
    if (t === 'places') { const o = marks.find(x => x.id === id); setName(o?.name ?? ''); setKind(o?.kind ?? 'OTHER'); if (o) { setPin([o.lat, o.lng]); if (fly) map.current?.fit([[o.lat, o.lng]]); } }
    if (t === 'points') { const o = shops.find(x => x.id === id); if (o?.lat != null && o.lng != null) { setPin([o.lat, o.lng]); if (fly) map.current?.fit([[o.lat, o.lng]]); } }
  });
  // What was open is gone (deleted here or on the phone): its form must not stay and save it again.
  const gone = sel !== null && sel !== NEW && (tab === 'places' ? l.data !== null && !mark : tab === 'zones' ? z.data !== null && !zone : false);
  const had = useRef<string | null>(null); // the restaurant whose point stood on the map when last looked
  useEffect(() => { if (gone || (point && !was && had.current === point.id)) close(); had.current = point && was ? point.id : null; }, [gone, point?.id, Boolean(was)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (shop) choose('points', shop.id); }, [shop?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next: LatLng[], at: number | null): void => { hist.current.set(next); setCorner(at); redraw(n => n + 1); };
  const undo = (): void => { hist.current.undo(); setCorner(null); redraw(n => n + 1); };
  const drop = (): void => { if (corner === null) return; const next = pts.filter((_, i) => i !== corner); change(next, next.length ? Math.min(corner, next.length - 1) : null); };
  const quote = async (p: LatLng): Promise<void> => {
    if (!from) return;
    setTo(p); setPrice(null); act.clear();
    await act.send<Quote>('GET', `/courier-zones/quote?restaurantId=${encodeURIComponent(from)}&lat=${p[0]}&lng=${p[1]}`, undefined, setPrice);
  };
  const events = {
    tap: (p: LatLng) => { if (act.busy) return; if (drawing) { const r = insertAfter(pts, corner, p); change(r.points, r.index); } else if (pinning) setPin(p); else if (tab === 'quote') void quote(p); },
    corner: (i: number) => setCorner(i), move: (i: number, p: LatLng) => change(pts.map((x, n) => (n === i ? p : x)), i), add: (i: number, p: LatLng) => { const r = insertAfter(pts, i, p); change(r.points, r.index); },
    pin: (p: LatLng) => { if (tab === 'quote') void quote(p); else setPin(p); }, zone: (id: string) => { if (tab === 'zones') choose('zones', id, false); },
    spot: (id: string) => { const [t, x] = [id.slice(0, 1), id.slice(2)]; choose(t === 'p' ? 'points' : 'places', x!, false); },
  };
  const live = useRef(events);
  live.current = events;
  useEffect(() => {
    const m = new EditMap({ tap: p => live.current.tap(p), corner: i => live.current.corner(i), move: (i, p) => live.current.move(i, p), add: (i, p) => live.current.add(i, p), pin: p => live.current.pin(p), spot: id => live.current.spot(id), zone: id => live.current.zone(id) });
    map.current = m;
    m.start(box.current!).then(() => { if (!shop) fitAll.current(); }).catch(e => { console.warn('[map]', e); setFailed(true); });
    return () => { m.stop(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { map.current?.satellite(sat); }, [sat]);
  const fitAll = useRef(() => undefined as void);
  fitAll.current = () => map.current?.fit([...zones.flatMap(x => x.polygon), ...shops.flatMap((p): LatLng[] => (p.lat !== null && p.lng !== null ? [[p.lat, p.lng]] : []))]);
  const loaded = useRef(false);
  useEffect(() => { if (z.data && !loaded.current && sel === null) { loaded.current = true; fitAll.current(); } }, [z.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const fromShop = shops.find(x => x.id === from), start: LatLng | null = fromShop?.lat != null && fromShop.lng != null ? [fromShop.lat, fromShop.lng] : null;
  const scene: EditScene = {
    zones: others, shape: drawing ? pts : null, corner, overlap: shape?.overlapZoneId ?? null, cross: sel !== null || tab === 'quote', pin: tab === 'quote' ? to : pinning ? pin : null, way: tab === 'quote' && start && to ? [start, to] : null,
    spots: [...(tab === 'zones' || tab === 'points' || tab === 'quote' ? shops.filter(p => p.lat !== null && p.lng !== null && !(tab === 'points' && p.id === sel)).map(p => ({ id: `p:${p.id}`, name: p.name, at: [p.lat!, p.lng!] as LatLng, kind: 'shop' as const, off: false, on: tab === 'quote' && p.id === from })) : []),
      ...(tab === 'places' ? marks.filter(m => m.id !== sel).map(m => ({ id: `l:${m.id}`, name: m.name, at: [m.lat, m.lng] as LatLng, kind: 'place' as const, off: !m.isActive, on: false })) : [])],
  };
  const sceneKey = JSON.stringify(scene);
  useEffect(() => { map.current?.draw(scene); }, [sceneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEsc(k.on, () => { if (sel) { guard(close); return true; } if (!dirty) onBack(); return true; });
  useKeys(k.on && drawing, (e, typing) => {
    if (typing || act.busy) return;
    if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); undo(); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(); }
  });

  const save = (): void => {
    if (tab === 'zones') {
      const body = { ...(!zone || clean(name) !== zone.name ? { name: clean(name) } : {}), ...(!zone || !same(pts, zone.polygon) ? { points: pts } : {}) };
      void act.send<{ zone: Zone }>(zone ? 'PATCH' : 'POST', zone ? `/courier-zones/${zone.id}` : '/courier-zones', body, () => { k.say(`${clean(name)}: zona saqlandi`); close(); });
    } else if (tab === 'places' && pin) void act.send(mark ? 'PUT' : 'POST', mark ? `/landmarks/${mark.id}` : '/landmarks', { name: clean(name), kind, lat: round6(pin[0]), lng: round6(pin[1]) }, () => { k.say(`${clean(name)}: saqlandi`); close(); });
    else if (point && pin) void act.send('PUT', `/courier-points/${point.id}`, { lat: round6(pin[0]), lng: round6(pin[1]) }, () => { k.say(`${point.name}: nuqta saqlandi`); close(); });
  };
  const ready = dirty && !act.busy && (drawing ? shape!.canSave && clean(name).length >= 2 : pin !== null && (tab === 'points' || clean(name).length >= 2));
  const inside = drawing && pts.length > 2 ? { shops: shops.filter(p => p.lat !== null && p.lng !== null && pointInPolygon([p.lat, p.lng], pts)).length, marks: marks.filter(m => pointInPolygon([m.lat, m.lng], pts)).length } : null;
  const pinWord = tab === 'points' && pin ? pointStatus(pin, zones) : null, find = fold(text);
  const row = (t: Tab, id: string, title: string, sub: string, off: boolean, dot?: string): JSX.Element => <button key={id} type="button" className="spotrow" aria-pressed={sel === id} data-off={off} onClick={() => choose(t, id)}><span className="what"><b>{title}</b><span>{sub}</span></span>{dot && <span className={`chip ${dot}`}>{dot === 'bad' ? 'yöq' : 'öçiq'}</span>}</button>;
  return (
    <div className="editor">
      <div className="editmap" ref={box} />
      {failed && <p className="mapfail">Xarita oçilmadi. Ilovani yopib qayta oçing.</p>}
      <aside className="card float left" aria-label="Zona va joylar">
        <header><IconButton n="left" label="Sozlamalarga qaytiş" className="btn" onClick={() => guard(onBack)} /><span className="what"><b>Zona va joylar</b></span></header>
        <Tabs<Tab> label="Nima özgaradi" list={[['zones', 'Zonalar'], ['points', 'Nuqtalar'], ['places', 'Joylar'], ['quote', 'Narx']]} value={tab} onPick={t => guard(() => { close(); setText(''); setTo(null); setPrice(null); setTab(t); })} />
        <Old error={z.error ?? l.error} />
        {tab === 'places' && <input type="search" placeholder={`${marks.length} ta joydan qidiriş`} aria-label="Joy qidiriş" value={text} onChange={e => setText(e.target.value)} />}
        {tab === 'quote' ? <div className="scroll formy">
          <label className="fld"><span>Qaysi restorandan</span><select value={from} onChange={e => { setFrom(e.target.value); setTo(null); setPrice(null); act.clear(); }}><option value="" disabled>Tanlang</option>{shops.map(p => <option key={p.id} value={p.id}>{p.name}{p.lat === null ? ' (nuqtasi yöq)' : ''}</option>)}</select></label>
          {!to && <p className="hintline">{from ? 'Endi xaritada mijozning uyini bosing.' : 'Restoranni tanlang, keyin xaritada mijozning uyini bosing.'}</p>}
          {act.busy && <p className="hintline">Hisoblanmoqda…</p>}{act.error && <div className="fail" role="alert">{act.error}</div>}
          {price && (price.quote.ok ? <div className="acct"><div className="fact total"><span>Mijoz tölaydi</span><b>{som(price.quote.priceSom ?? 0)}</b></div><div className="fact"><span>Yöl</span><b>{price.roadM === undefined ? '' : road(price.roadM)}</b></div><div className="fact"><span>Tarif</span><b>{price.inside ? 'markaz içida' : 'markazdan taşqari'}</b></div><div className="fact"><span>Kuryerga</span><b>{som(price.quote.courierSom ?? 0)}</b></div><div className="fact"><span>DS uluşi</span><b>{som(price.quote.dsShareSom ?? 0)}</b></div></div> : <div className="note"><b>Narx çiqmaydi</b>{quoteWhy(price.quote.reason)}</div>)}
        </div> : <div className="scroll">
          {tab === 'zones' && zones.map(x => row('zones', x.id, x.name, `${x.polygon.length} burçak`, !x.isActive, x.isActive ? undefined : 'off'))}
          {tab === 'points' && shops.map(p => row('points', p.id, p.name, p.lat === null || p.lng === null ? 'nuqtasi qöyilmagan' : pointStatus([p.lat, p.lng], zones).text, false, p.lat === null ? 'bad' : undefined))}
          {tab === 'places' && marks.filter(m => !find || fold(`${m.name} ${kindText(m.kind)}`).includes(find)).map(m => row('places', m.id, m.name, kindText(m.kind), !m.isActive, m.isActive ? undefined : 'off'))}
          {!(tab === 'zones' ? z : l).data && !(tab === 'zones' ? z : l).error && <p className="empty">Yuklanmoqda…</p>}{tab === 'zones' && z.data && !zones.length && <p className="empty">Zona yöq. Avval «Markaz»ni çizing: narx şunga boğliq.</p>}
        </div>}
        {(tab === 'zones' || tab === 'places') && <button type="button" className="btn wide" disabled={tab === 'zones' ? !z.data : !l.data} onClick={() => choose(tab, NEW)}><Icon n="plus" s={18} />{tab === 'zones' ? 'Zona çiziş' : 'Joy qöşiş'}</button>}
      </aside>
      {sel && (drawing || pinning) && <aside className="card float right" aria-label="Tahrirlaş">
        <header><span className="what"><b>{sel === NEW ? (drawing ? 'Yangi zona' : 'Yangi joy') : zone?.name ?? mark?.name ?? point?.name ?? ''}</b><span>{drawing ? 'Yetkaziş narxi zonaga boğliq' : tab === 'points' ? 'Kuryer şu nuqtaga boradi' : 'Mijoz manzil tanlaganda körinadi'}</span></span><IconButton n="x" label="Yopiş" onClick={() => guard(close)} /></header>
        {tab !== 'points' && <Field label="Nomi" value={name} onChange={setName} max={60} />}
        {tab === 'places' && <label className="fld"><span>Turi</span><select value={kind} onChange={e => setKind(e.target.value)}>{(l.data?.kinds ?? []).map(x => <option key={x} value={x}>{kindText(x)}</option>)}</select></label>}
        {drawing && <>
          <ul className="tips"><li>Xaritaga bosing: yangi burçak</li><li>Burçakni suring: joyi özgaradi</li><li>Oraliqdagi kiçik nuqtani suring: qöşimça burçak</li><li><kbd>Del</kbd> tanlangan burçakni oladi, <kbd>Ctrl Z</kbd> orqaga qaytaradi</li></ul>
          <div className="row"><button type="button" className="btn grow" disabled={!hist.current.canUndo} onClick={undo}><Icon n="undo" s={17} />Orqaga</button><button type="button" className="btn grow" disabled={corner === null} onClick={drop}><Icon n="trash" s={17} />Burçakni oliş</button></div>
          {shape && <div className={`note ${shape.tone === 'bad' ? 'red' : shape.tone === 'ok' ? 'plain' : ''}`}><b>{shape.text}</b>{inside && `Içida ${inside.shops} ta restoran, ${inside.marks} ta joy bor.`}</div>}
          {zone && <label className="swrow"><span>Zona işlaydi</span><Switch label="Zona işlaydi" on={zone.isActive} disabled={dirty} onFlip={on => ask.ask({ title: on ? `«${zone.name}» zonasi yoqilsinmi?` : `«${zone.name}» zonasi öçirilsinmi?`, text: on ? 'Yangi buyurtmalarda narx şu zona bilan hisoblanadi.' : 'Narx hisobida qatnaşmaydi. Çizilgani saqlanadi.', go: on ? 'Ha, yoqaman' : 'Ha, öçiraman', danger: !on, done: `${zone.name}: ${on ? 'yoqildi' : 'öçirildi'}`, call: ['PATCH', `/courier-zones/${zone.id}`, { isActive: on }] })} /></label>}
        </>}
        {pinning && <>{!pin && <p className="hintline">Xaritada kerakli joyni bosing. Aniq qöyiş uçun sputnikni yoqing.</p>}
          <PointField pin={pin} onPin={p => { setPin(p); map.current?.fit([p]); }} />
          {pinWord && <div className={`note ${pinWord.tone === 'ok' ? 'plain' : ''}`}><b>{pinWord.text}</b></div>}
          {mark && <label className="swrow"><span>Mijozga körinadi</span><Switch label="Mijozga körinadi" on={mark.isActive} disabled={dirty || act.busy} onFlip={on => void act.send('PUT', `/landmarks/${mark.id}`, { isActive: on }, () => k.say(`${mark.name}: ${on ? 'körinadi' : 'yaşirildi'}`))} /></label>}</>}
        <span className="gap" />
        {act.error && <div className="fail" role="alert">{act.error}</div>}
        {mark && <button type="button" className="btn reddish" onClick={() => ask.ask({ title: `«${mark.name}» öçirilsinmi?`, text: 'Joy röyxatdan butunlay öçadi. Vaqtinça yaşiriş uçun yuqoridagi tugmani öçiring.', go: 'Ha, öçiraman', danger: true, done: `${mark.name} öçirildi`, call: ['DELETE', `/landmarks/${mark.id}`] })}>Joyni öçiriş</button>}
        {point && was && <button type="button" className="btn reddish" onClick={() => ask.ask({ title: `${point.name}: nuqta olib taşlansinmi?`, text: 'Nuqtasiz restoranga kuryer narxi çiqmaydi.', go: 'Ha, olib taşlayman', danger: true, done: `${point.name}: nuqta olindi`, call: ['PUT', `/courier-points/${point.id}`, null] })}>Nuqtani olib taşlaş</button>}
        <div className="row"><button type="button" className="btn grow" disabled={act.busy} onClick={() => guard(close)}>Bekor</button><button type="button" className="btn primary grow" disabled={!ready} onClick={save}>{act.busy ? 'Kuting…' : 'Saqlaş'}</button></div>
      </aside>}
      <div className="maptools"><button type="button" className="btn" onClick={() => setSat(!sat)}><Icon n="layers" s={18} />{sat ? 'Sxema' : 'Sputnik'}</button><button type="button" className="btn" onClick={() => fitAll.current()}><Icon n="map" s={18} />Hammasi körinsin</button></div>
      {ask.node}
      {leave && <Dialog title="Özgariş saqlanmagan" text="Ketsangiz, hozir qilgan özgarişingiz yöqoladi." go="Ha, taşlab ketaman" danger back="Davom etaman" onClose={() => setLeave(null)} onGo={() => { const f = leave; setLeave(null); close(); setTimeout(f, 0); }} />}
    </div>
  );
}

/** The same point as numbers: what Google Maps or a Telegram location gives can be pasted here. */
function PointField({ pin, onPin }: { pin: LatLng | null; onPin: (p: LatLng) => void }): JSX.Element {
  const [t, setT] = useState('');
  useEffect(() => { setT(pin ? `${round6(pin[0])}, ${round6(pin[1])}` : ''); }, [pin?.[0], pin?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = typedPoint(t);
  return <Field label="Koordinata, nusxasini qöyiş mumkin" value={t} max={40} placeholder="40.030412, 65.667210" error={t && !p ? 'Masalan: 40.030412, 65.667210' : null} onChange={v => { setT(v); const x = typedPoint(v); if (x) onPin([round6(x.lat), round6(x.lng)]); }} />;
}
