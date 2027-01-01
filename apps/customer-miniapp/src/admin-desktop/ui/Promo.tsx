import { useEffect, useState } from 'react';
import { clean, HEADLINE_MAX, moved, slideMissing, slideState, slideTarget, SUBLINE_MAX, TONES, type Dish, type Promo as Offer, type PromoBoard, type Slide } from '../core/control';
import { failText } from '../core/errors';
import { fold, num, som } from '../core/format';
import { Chips, Dialog, Field, Head, MAYBE_MADE, Old, PictureButton, Switch, useAsk, useSend, type Kit } from './ctlParts';
import { Icon } from './icons';
import { Empty } from './moneyParts';
import { IconButton, usePoll } from './parts';

const DISHES_MAX = 60;
type Ask = ReturnType<typeof useAsk>['ask'];

/** The pictures of slides that are still off need the session, so they come through the door and are kept by their version. */
const kept = new Map<string, Promise<string | null>>();
function SlidePicture({ k, s }: { k: Kit; s: Slide }): JSX.Element {
  const key = `${s.id}:${s.imageVersion ?? 0}`;
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!s.hasImage) return;
    let here = true;
    const p = kept.get(key) ?? k.store.host.picture(`/api/v1/admin/promo/banners/${s.id}/image?v=${s.imageVersion ?? 0}`);
    kept.set(key, p);
    void p.then(url => { if (!url) kept.delete(key); if (here) setGot({ key, url }); });
    return () => { here = false; };
  }, [key, s.hasImage]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = got?.key === key ? got.url : null;
  return url ? <img className="slidepic" src={url} alt={s.title} draggable={false} /> : <span className="slidepic none"><Icon n="picture" s={26} />{!s.hasImage ? 'Rasm qöyilmagan' : got?.key === key ? 'Rasm oçilmadi' : ''}</span>;
}

export function Promo({ k }: { k: Kit }): JSX.Element {
  const q = usePoll<PromoBoard>(x => k.store.api.get(x), '/promo', 30_000, k.on);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState<'slide' | 'offer' | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [order, setOrder] = useState<Slide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const a = useAsk(k, q.reload);
  const slides = order ?? q.data?.banners ?? [], offers = q.data?.promotions ?? [];
  const slide = slides.find(s => s.id === sel) ?? null, offer = offers.find(o => o.id === sel) ?? null;
  /** Each place is its own question to the server, so the picture is asked again afterwards even when one of them fails. */
  const put = async (id: string, to: number): Promise<void> => {
    if (order) return;
    const next = moved(slides, id, to);
    if (!next.changed.length) return;
    setOrder(next.list); setError(null);
    for (const c of next.changed) { const r = await k.store.api.send('PUT', `/promo/banners/${c.id}`, { position: c.position }); if (!r.ok) { setError(`Tartib töliq saqlanmadi. ${failText(r)}`); break; } }
    await q.reload(); setOrder(null);
  };
  return (
    <section className="page table promo" hidden={!k.on} aria-label="Aksiya">
      <header className="bar"><h1>Aksiya va slaydlar</h1><span className="gap" /><Old error={error ?? (q.data ? q.error : null)} /><button type="button" className="btn small" disabled={!q.data} onClick={() => setAdding('slide')}><Icon n="plus" s={18} />Slayd qöşiş</button><button type="button" className="btn small" disabled={!q.data} onClick={() => setAdding('offer')}><Icon n="plus" s={18} />Aksiya qöşiş</button></header>
      <div className="split">
        <div className="stack">
          <div className="card slides"><header><span className="what"><b>Mijozning boş sahifasidagi slaydlar</b><span>Çapdan öngga şu tartibda aylanadi. Tartibni özgartiriş uçun suring.</span></span></header>
            <div className="scroll"><div className="slidegrid">{slides.map((s, i) => { const st = slideState(s); return <div key={s.id} className="slide" data-row={s.id} data-on={s.id === sel} data-drag={drag === s.id} draggable={!order} onDragStart={e => { setDrag(s.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)}
              onDragOver={e => { if (drag && drag !== s.id) e.preventDefault(); }} onDrop={e => { e.preventDefault(); if (drag) void put(drag, i); setDrag(null); }}>
              <button type="button" className="open" aria-label={`${s.title}: oçiş`} aria-pressed={s.id === sel} onClick={() => setSel(s.id)}><SlidePicture k={k} s={s} /><span className="what"><b>{i + 1}. {s.title}</b><span>{slideTarget(s)}</span></span></button>
              <div className="row"><span className={`chip ${st.tone}`}>{st.text}</span><span className="gap" /><IconButton n="left" label="Oldinga suriş" onClick={() => void put(s.id, i - 1)} /><IconButton n="right" label="Keyinga suriş" onClick={() => void put(s.id, i + 1)} />
                <Switch label={`${s.title}: körsatiş`} on={s.isActive} disabled={!s.hasImage && !s.isActive} onFlip={on => flip(a.ask, s, on)} /></div></div>; })}</div>
              {!slides.length && <Empty error={q.error} wait={!q.data} title="Slayd yöq" text="«Slayd qöşiş»ni bosing, keyin rasmini qöying." />}</div></div>
          <div className="grid offer1" role="table" aria-label="Aksiyalar"><div className="tr head" role="row">{['Aksiya', 'Restoran', 'Taomlar', 'Bittada sovğa', ''].map((t, i) => <span key={i} role="columnheader">{t}</span>)}</div>
            <div className="scroll">{offers.map(o => <div key={o.id} className="tr" role="row" data-row={o.id} aria-selected={o.id === sel} onClick={() => setSel(o.id)}><b role="cell">{o.title}</b><span role="cell">{o.restaurantName}</span><span role="cell">{o.dishes.length ? o.dishes.map(d => d.name).join(', ') : <span className="chip warnc">taom tanlanmagan</span>}</span><span role="cell">{o.maxFreePerOrder ? `${o.maxFreePerOrder} tagaça` : 'çegarasiz'}</span>
              <span role="cell"><Switch label={`${o.title}: yoqiş`} on={o.isActive} disabled={!o.isActive && !o.dishes.length} onFlip={on => a.ask(on ? { title: `«${o.title}» aksiyasi yoqilsinmi?`, text: `${o.restaurantName}: har ikkinçi taom bepul böladi. Menyuda «1+1» yozuvi çiqadi.`, go: 'Ha, yoqaman', done: `${o.title} yoqildi`, call: ['PUT', `/promo/promotions/${o.id}`, { isActive: true }] } : { title: `«${o.title}» aksiyasi öçirilsinmi?`, text: 'Yangi buyurtmalarda sovğa berilmaydi. Oldin berilganlari özgarmaydi.', go: 'Ha, öçiraman', danger: true, done: `${o.title} öçirildi`, call: ['PUT', `/promo/promotions/${o.id}`, { isActive: false }] })} /></span></div>)}
              {!offers.length && <Empty error={q.error} wait={!q.data} title="Aksiya yöq" text="1+1 aksiyasi: bir taom olinsa, ikkinçisi bepul." />}</div></div>
        </div>
        {slide ? <SlideCard key={slide.id + slide.imageVersion + slide.cutoutVersion} k={k} s={slide} ask={a.ask} reload={q.reload} onClose={() => setSel(null)} /> : offer ? <OfferCard key={offer.id} k={k} o={offer} ask={a.ask} reload={q.reload} onClose={() => setSel(null)} /> : <aside className="card"><div className="empty mid"><b>Slayd yoki aksiyani tanlang</b><p>Rasmi, yozuvi va taomlari şu yerda oçiladi.</p></div></aside>}
      </div>
      <footer className="keys">Taomlari tanlanmagan aksiya yoqilmaydi<span className="gap" />Rasmsiz slayd mijozga körinmaydi</footer>
      {adding && q.data && <NewOne k={k} what={adding} board={q.data} reload={q.reload} onClose={() => setAdding(null)} onMade={setSel} />}
      {a.node}
    </section>
  );
}
const flip = (ask: Ask, s: Slide, on: boolean): void => ask(on ? { title: `«${s.title}» slaydi yoqilsinmi?`, text: 'Mijozlar uni darhol boş sahifada köradi.', go: 'Ha, yoqaman', done: `${s.title} yoqildi`, call: ['PUT', `/promo/banners/${s.id}`, { isActive: true }] } : { title: `«${s.title}» slaydi öçirilsinmi?`, text: 'Mijozlarga körinmaydi. Rasmi va yozuvi saqlanadi.', go: 'Ha, öçiraman', done: `${s.title} öçirildi`, call: ['PUT', `/promo/banners/${s.id}`, { isActive: false }] });

function NewOne({ k, what, board, reload, onClose, onMade }: { k: Kit; what: 'slide' | 'offer'; board: PromoBoard; reload: () => Promise<void>; onClose: () => void; onMade: (id: string) => void }): JSX.Element {
  const [title, setTitle] = useState('');
  const [to, setTo] = useState('');
  const act = useSend(k.store, reload);
  const slide = what === 'slide';
  const go = (): void => void act.send<{ id: string }>('POST', slide ? '/promo/banners' : '/promo/promotions', slide ? { title: clean(title), ...(to.startsWith('p:') ? { promotionId: to.slice(2) } : to ? { restaurantId: to.slice(2) } : {}) } : { title: clean(title), restaurantId: to.slice(2) }, r => { onMade(r.id); onClose(); k.say(slide ? 'Slayd qöşildi. Endi rasmini qöying' : 'Aksiya qöşildi. Endi taomlarini tanlang'); }, { NO_ANSWER: MAYBE_MADE });
  return (
    <Dialog title={slide ? 'Slayd qöşiş' : 'Aksiya qöşiş'} text={slide ? 'Rasm qöyilmaguniça va yoqilmaguniça mijozga körinmaydi.' : '1+1: tanlangan taomning har ikkinçisi bepul.'} go="Qöşiş" disabled={clean(title).length < 2 || (!slide && !to)} busy={act.busy} error={act.error} onGo={go} onClose={onClose}>
      <Field label={slide ? 'Nomi, özingiz uçun' : 'Aksiya nomi, mijoz köradi'} value={title} onChange={setTitle} max={60} placeholder={slide ? 'Masalan: Turon kabob' : 'Masalan: 1+1 lavaş'} />
      <label className="fld"><span>{slide ? 'Bosilganda nima oçiladi' : 'Qaysi restoran'}</span><select value={to} onChange={e => setTo(e.target.value)}>{slide ? <option value="">Heç narsa</option> : <option value="" disabled>Tanlang</option>}
        {slide && board.promotions.length > 0 && <optgroup label="Aksiyalar">{board.promotions.map(o => <option key={o.id} value={`p:${o.id}`}>{o.title}, {o.restaurantName}</option>)}</optgroup>}<optgroup label="Restoranlar">{board.restaurants.map(r => <option key={r.id} value={`r:${r.id}`}>{r.name}</option>)}</optgroup></select></label>
    </Dialog>
  );
}

function SlideCard({ k, s, ask, reload, onClose }: { k: Kit; s: Slide; ask: Ask; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const [title, setTitle] = useState(s.title);
  const [head, setHead] = useState(s.headline ?? '');
  const [sub, setSub] = useState(s.subline ?? '');
  const [tone, setTone] = useState<string | null>(s.tone);
  const [dish, setDish] = useState(s.productId ?? '');
  const act = useSend(k.store, reload);
  const dishes = usePoll<{ dishes: Dish[] }>(x => k.store.api.get(x), s.restaurantId ? `/promo/banners/${s.id}/dishes` : null, 0, k.on);
  const body = { ...(clean(title) !== s.title ? { title: clean(title) } : {}), ...(clean(head) !== (s.headline ?? '') ? { headline: clean(head) } : {}), ...(clean(sub) !== (s.subline ?? '') ? { subline: clean(sub) } : {}), ...(tone !== s.tone ? { tone: tone ?? '' } : {}), ...(dish !== (s.productId ?? '') ? { productId: dish } : {}) };
  const changed = Object.keys(body).length > 0, look = TONES.find(t => t[0] === tone), no = slideMissing(s), picked = dishes.data?.dishes.find(d => d.id === dish);
  return (
    <aside className="card" aria-label={`Slayd: ${s.title}`}>
      <Head onClose={onClose}><span className="what sel"><b>{s.title}</b><span>{slideTarget(s)}</span></span></Head>
      <div className="scroll formy">
        <div className="bubble" style={{ background: look?.[2] ?? 'var(--deep)', color: look?.[3] ?? 'var(--sub)' }}><b>{clean(head) || 'Katta nomi'}</b>{clean(sub) && <span>{clean(sub)}</span>}{picked && <em>{som(picked.priceSom)}</em>}</div>
        {no && <p className="hintline">Yangi ilovadagi aylanma slayd uçun yetişmaydi: {no}. Ungaça eski rasm körinadi.</p>}
        <Field label="Katta nomi" value={head} onChange={setHead} max={HEADLINE_MAX} hint={`${head.length} / ${HEADLINE_MAX}`} /><Field label="Ikkinçi qator, şart emas" value={sub} onChange={setSub} max={SUBLINE_MAX} hint={`${sub.length} / ${SUBLINE_MAX}`} />
        <div className="tones" role="radiogroup" aria-label="Fon rangi">{TONES.map(([key, name, ground]) => <button key={key} type="button" role="radio" aria-checked={tone === key} aria-label={name} title={name} style={{ background: ground }} onClick={() => setTone(key)}>{tone === key && <Icon n="check" s={16} />}</button>)}</div>
        {s.restaurantId && <label className="fld"><span>Narxi çiqadigan taom</span><select value={dish} onChange={e => setDish(e.target.value)}><option value="">Narxsiz</option>{dish && !dishes.data && <option value={dish}>{s.productName}</option>}{dishes.data?.dishes.map(d => <option key={d.id} value={d.id}>{d.name}, {num(d.priceSom)}</option>)}</select></label>}
        <Field label="Nomi, özingiz uçun" value={title} onChange={setTitle} max={60} />
      </div>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="two2"><PictureButton k={k} path={`/promo/banners/${s.id}/image`} text={s.hasImage ? 'Boşqa rasm' : 'Rasm qöyiş'} done={`${s.title}: rasm saqlandi`} onDone={reload} /><PictureButton k={k} cutout path={`/promo/banners/${s.id}/cutout`} text={s.cutoutVersion === null ? 'Fonsiz rasm' : 'Boşqa fonsiz'} done={`${s.title}: fonsiz rasm saqlandi`} onDone={reload} /></div>
      <div className="row"><button type="button" className="btn square reddish" aria-label="Slaydni öçirib taşlaş" title="Slaydni öçirib taşlaş" onClick={() => ask({ title: `«${s.title}» slaydi öçirib taşlansinmi?`, text: 'Rasmi va yozuvi butunlay öçadi. Qaytarib bölmaydi.', go: 'Ha, öçirib taşlayman', danger: true, done: `${s.title} öçirildi`, call: ['DELETE', `/promo/banners/${s.id}`] })}><Icon n="trash" s={18} /></button>
        <button type="button" className="btn primary grow" disabled={!changed || clean(title).length < 2 || act.busy} onClick={() => void act.send('PUT', `/promo/banners/${s.id}`, body, () => k.say(`${clean(title)}: saqlandi`))}>{act.busy ? 'Kuting…' : 'Saqlaş'}</button></div>
    </aside>
  );
}

function OfferCard({ k, o, ask, reload, onClose }: { k: Kit; o: Offer; ask: Ask; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const [picking, setPicking] = useState(false);
  const act = useSend(k.store, reload);
  const caps = [0, 1, 2, 3, 5];
  return (
    <aside className="card" aria-label={`Aksiya: ${o.title}`}>
      <Head onClose={onClose}><span className="what sel"><b>{o.title}</b><span>{o.restaurantName}</span></span><span className={`chip ${o.isActive ? 'ok' : ''}`}>{o.isActive ? 'Yoqilgan' : 'Öçiq'}</span></Head>
      <div className="scroll formy"><span className="lab">Bitta buyurtmada neçta bepul böladi</span>
        <Chips label="Bepul soni" list={(caps.includes(o.maxFreePerOrder ?? 0) ? caps : [...caps, o.maxFreePerOrder!]).map(n => [n, n ? `${n} tagaça` : 'Çegarasiz'] as const)} value={o.maxFreePerOrder ?? 0} disabled={act.busy} onPick={n => void act.send('PUT', `/promo/promotions/${o.id}`, { maxFreePerOrder: n }, () => k.say(n ? `${o.title}: ${n} tagaça bepul` : `${o.title}: çegara olindi`))} />
        <h3>Taomlar, {o.dishes.length} ta</h3>{o.dishes.map(d => <div key={d.id} className="fact"><span className="ink">{d.name}{!d.isAvailable && ' (hozir yöq)'}</span><b>{num(d.priceSom)}</b></div>)}{!o.dishes.length && <p className="empty">Hali tanlanmagan: aksiyani yoqib bölmaydi.</p>}</div>
      {act.error && <div className="fail" role="alert">{act.error}</div>}
      <div className="row"><button type="button" className="btn square reddish" aria-label="Aksiyani öçirib taşlaş" title="Aksiyani öçirib taşlaş" onClick={() => ask({ title: `«${o.title}» aksiyasi öçirib taşlansinmi?`, text: 'Aksiya butunlay öçadi. Oldingi buyurtmalardagi sovğalar özgarmaydi.', go: 'Ha, öçirib taşlayman', danger: true, done: `${o.title} öçirildi`, call: ['DELETE', `/promo/promotions/${o.id}`] })}><Icon n="trash" s={18} /></button><button type="button" className="btn primary grow" onClick={() => setPicking(true)}>Taomlarni tanlaş</button></div>
      {picking && <DishDialog k={k} o={o} reload={reload} onClose={() => setPicking(false)} />}
    </aside>
  );
}

function DishDialog({ k, o, reload, onClose }: { k: Kit; o: Offer; reload: () => Promise<void>; onClose: () => void }): JSX.Element {
  const q = usePoll<{ dishes: Dish[] }>(x => k.store.api.get(x), `/promo/promotions/${o.id}/dishes`, 0, true);
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set(o.productIds));
  const [text, setText] = useState('');
  const act = useSend(k.store, reload);
  const list = (q.data?.dishes ?? []).filter(d => fold(`${d.name} ${d.category ?? ''}`).includes(fold(text))), groups = [...new Set(list.map(d => d.category ?? 'Boşqa'))];
  const full = ids.size >= DISHES_MAX;
  return (
    <Dialog wide title={`${o.title}: taomlar`} text={`${o.restaurantName}. Tanlandi: ${ids.size} ta${full ? ', köpi bilan 60 ta' : ''}${o.isActive && !ids.size ? '. Yoqilgan aksiyada kamida bitta taom qolsin' : ''}`} go="Saqlaş" disabled={!q.data || (o.isActive && !ids.size)} busy={act.busy} error={act.error ?? q.error} onClose={onClose}
      onGo={() => void act.send('PUT', `/promo/promotions/${o.id}`, { productIds: [...ids] }, () => { k.say(`${o.title}: ${ids.size} ta taom saqlandi`); onClose(); })}>
      <input type="search" placeholder="Taom nomi" aria-label="Taom qidiriş" value={text} onChange={e => setText(e.target.value)} />
      <div className="dishes">{groups.map(g => <div key={g} role="group" aria-label={g}><span className="lab">{g}</span>{list.filter(d => (d.category ?? 'Boşqa') === g).map(d => <label key={d.id}><input type="checkbox" checked={ids.has(d.id)} disabled={full && !ids.has(d.id)} onChange={() => setIds(x => { const n = new Set(x); if (!n.delete(d.id)) n.add(d.id); return n; })} /><span>{d.name}</span><b>{num(d.priceSom)}</b></label>)}</div>)}
        {!list.length && <p className="empty">{q.data ? 'Topilmadi.' : q.error ? '' : 'Yuklanmoqda…'}</p>}</div>
    </Dialog>
  );
}
