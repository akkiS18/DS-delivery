import { useEffect, useMemo, useState } from 'react';
import { CircleAlert, CircleDollarSign, Minus, Plus } from 'lucide-react';
import { Icon } from './ui';
import { DishPic, FlowBar, FlowButton, FlowHead, FlowSheet } from './Flow';
import { api, ApiError } from '../lib/api';
import { FLAT_PRICING, referenceUnitPrice } from '../lib/fee';
import { som } from '../lib/format';
import { haptic, pushBackHandler } from '../lib/telegram';
import type { OrderView, Product, ShortageChange, ShortageQuote } from '../lib/types';
import { useApp, useLoad } from '../state';
import { textOf } from '../i18n';

const refusal = (e: unknown, t: ReturnType<typeof textOf>): string => {
  switch (e instanceof ApiError ? e.code : '') {
    case 'NOTHING_LEFT': return t('Kamida bitta taom qolsin yoki menyudan boshqasini tanlang.');
    case 'DISH_UNAVAILABLE': return t('Tanlagan taomingiz hozir yo‘q. Boshqasini tanlang.');
    case 'EXTRA_NOT_ALLOWED': return t('Bu buyurtmaga qo‘shimcha to‘lov qilib bo‘lmaydi. Arzonroq taom tanlang.');
    case 'TOO_LARGE': return t('Naqd buyurtma uchun summa juda katta bo‘lib ketdi. Kamroq taom tanlang.');
    case 'TOTAL_CHANGED': return t('Summa o‘zgardi. Yangi summani ko‘rib, yana bosing.');
    default: return t('Saqlab bo‘lmadi. Qayta urinib ko‘ring');
  }
};

/** "Buyurtmani o‘zgartirish": the rest of the order with fewer or more of each, and other dishes from the menu. Every sum comes from the server. */
export function ShortageEdit({ o, onClose, onDone, onStale }: { o: OrderView; onClose: () => void; onDone: (o: OrderView) => void; onStale: () => void }) {
  const t = textOf(o.restaurantKind);
  const { toast } = useApp();
  const missing = useMemo(() => new Set(o.shortage!.missing.map(m => m.itemId)), [o.shortage]);
  const dishes = o.items.filter(i => i.id && !i.packaging);
  const kept = dishes.filter(i => !missing.has(i.id!));
  const promo = dishes.some(i => i.unitSom === 0); // 1+1: the free unit belongs to a paid one, so nothing is edited by hand
  const [qty, setQty] = useState<Record<string, number>>({});
  const [extra, setExtra] = useState<Array<{ p: Product; unitSom: number; quantity: number }>>([]);
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState<ShortageQuote | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => (adding ? undefined : pushBackHandler(onClose)), [adding, onClose]);

  const change = useMemo<ShortageChange>(() => {
    const quantities: Record<string, number> = {};
    const add = extra.map(e => ({ productId: e.p.id, quantity: e.quantity }));
    for (const i of kept) {
      const want = qty[i.id!] ?? i.quantity;
      if (want < i.quantity) quantities[i.id!] = want;
      else if (want > i.quantity && i.productId) add.push({ productId: i.productId, quantity: want - i.quantity }); // more of it = one more line at today's price
    }
    return { quantities, add };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qty, extra, o]);

  useEffect(() => {
    const ac = new AbortController();
    setQuote(null);
    const timer = window.setTimeout(() => {
      api.shortageQuote(o.id, change, ac.signal).then(q => { setQuote(q); setProblem(null); }, e => {
        if ((e as { name?: string }).name === 'AbortError') return;
        if (e instanceof ApiError && e.code === 'STALE') onStale(); else setProblem(refusal(e, t));
      });
    }, 250);
    return () => { window.clearTimeout(timer); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change, again, o.id]);

  const save = async () => {
    if (!quote || busy) return;
    setBusy(true);
    try { onDone((await api.shortageKeep(o.id, change, quote.newTotalSom)).order); }
    catch (e) {
      haptic.error();
      if (e instanceof ApiError && e.code === 'STALE') { onStale(); return; }
      toast(refusal(e, t));
      setBusy(false);
      setAgain(n => n + 1);
    }
  };
  const step = (id: string, q: number) => { haptic.tap(); setQty(s => ({ ...s, [id]: q })); };
  const stepExtra = (id: string, d: number) => { haptic.tap(); setExtra(s => s.map(e => (e.p.id === id ? { ...e, quantity: e.quantity + d } : e)).filter(e => e.quantity > 0)); };
  const pick = (p: Product, unitSom: number) => { haptic.tap(); setExtra(s => (s.some(e => e.p.id === p.id) ? s.map(e => (e.p.id === p.id ? { ...e, quantity: Math.min(20, e.quantity + 1) } : e)) : [...s, { p, unitSom, quantity: 1 }])); setAdding(false); };

  const stepper = (name: string, n: number, less: () => void, more: (() => void) | null) => (
    <div className="fstep">
      <button type="button" disabled={promo || n === 0} onClick={less} aria-label={t('Kamaytirish: {name}', { name })}><Icon as={Minus} size={20} /></button>
      <span className="mono">{n}</span>
      <button type="button" disabled={promo || !more || n >= 20} onClick={() => more?.()} aria-label={t('Ko‘paytirish: {name}', { name })}><Icon as={Plus} size={20} /></button>
    </div>
  );
  const diff = quote?.diffSom ?? 0;
  const pays = quote !== null && diff > 0 && !quote.cash;
  return (
    <div className="flow with-bar">
      <FlowHead back={onClose} title={t('Buyurtmani o‘zgartirish')} sub={`#${o.code}, ${o.restaurantName}`} />
      <div className="fshort">
        {dishes.filter(i => missing.has(i.id!)).map(i => (
          <article key={i.id} className="citem gone"><DishPic url={i.imageUrl} name={i.name} /><div className="citem-body"><h2>{i.name}</h2></div><span className="ftag">{t('Tugagan')}</span></article>
        ))}
        {kept.map(i => {
          const n = qty[i.id!] ?? i.quantity;
          return (
            <article key={i.id} className="citem">
              <DishPic url={i.imageUrl} name={i.name} />
              <div className="citem-body"><h2>{i.name}</h2><p className="citem-note mono">{som(i.unitSom)}</p></div>
              {stepper(i.name, n, () => step(i.id!, n - 1), i.productId && !i.grams ? () => step(i.id!, n + 1) : null)}
            </article>
          );
        })}
        {extra.map(e => (
          <article key={e.p.id} className="citem">
            <DishPic url={e.p.imageUrl} name={e.p.name} />
            <div className="citem-body"><h2>{e.p.name}</h2><p className="citem-note mono">{som(e.unitSom)}</p></div>
            {stepper(e.p.name, e.quantity, () => stepExtra(e.p.id, -1), () => stepExtra(e.p.id, 1))}
          </article>
        ))}
        {promo
          ? <div className="fnote" style={{ marginTop: 16 }}><Icon as={CircleAlert} size={22} /><div>{t('Bu buyurtmada 1+1 aksiya bor, shuning uchun qolgan taomlarni o‘zgartirib bo‘lmaydi: shu holicha olasiz yoki bekor qilasiz.')}</div></div>
          : <button type="button" className="cmore" onClick={() => { haptic.tap(); setAdding(true); }}><Icon as={Plus} size={22} />{t('Menyudan taom qo‘shish')}</button>}
      </div>
      <FlowBar raised>
        {problem && !quote ? <div className="fnote bad" role="alert"><Icon as={CircleAlert} size={22} /><div>{problem}</div></div> : <>
          <div className="fsum soft"><span>{o.payment?.method === 'CASH' ? t('Avvalgi summa') : t('To‘lagansiz')}</span><span className="mono">{som(o.shortage!.oldTotalSom)}</span></div>
          <div className="fsum total"><span>{t('Yangi summa')}</span><span className="mono">{quote ? som(quote.newTotalSom) : t('Hisoblanyapti…')}</span></div>
          {quote && !quote.cash && diff !== 0 && <div className="fnote"><Icon as={CircleDollarSign} size={22} /><div>{diff < 0 ? t('{sum} sizga qaytariladi', { sum: som(-diff) }) : t('Yana {sum} to‘laysiz', { sum: som(diff) })}</div></div>}
        </>}
        <FlowButton tone={quote ? 'go' : 'wait'} disabled={!quote} busy={busy} label={pays ? t('{sum} to‘lash', { sum: som(diff) }) : t('Buyurtmani yangilash')} onClick={() => void save()} />
      </FlowBar>
      {adding && o.restaurantId && <AddDish restaurantId={o.restaurantId} hide={new Set(dishes.flatMap(i => (i.productId ? [i.productId] : [])))} onPick={pick} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Only the dishes that can be ordered this minute; the ones already in the order have their own + button. */
function AddDish({ restaurantId, hide, onPick, onClose }: { restaurantId: string; hide: Set<string>; onPick: (p: Product, unitSom: number) => void; onClose: () => void }) {
  const menu = useLoad(signal => api.menu(restaurantId, signal), [restaurantId]);
  const t = textOf(menu.data?.restaurant.kind);
  const [cat, setCat] = useState<string | null>(null);
  const all = (menu.data?.products ?? []).filter(p => p.isAvailable && !p.weight && !hide.has(p.id)); // a weighed good needs its own question, not one more unit
  const cats = (menu.data?.categories ?? []).filter(c => all.some(p => p.categoryId === c.id));
  const base = menu.data?.pricing ?? FLAT_PRICING;
  return (
    <FlowSheet title={t('Taom qo‘shish')} onClose={onClose}>
      {cats.length > 1 && (
        <div className="fcats">
          <button type="button" aria-pressed={cat === null} onClick={() => setCat(null)}>{t('Hammasi')}</button>
          {cats.map(c => <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}
        </div>
      )}
      <div className="fadd">
        {menu.loading && <div className="co-load" />}
        {menu.error && <FlowButton tone="next" label={t('Qayta urinish')} onClick={menu.reload} />}
        {all.filter(p => cat === null || p.categoryId === cat).map(p => (
          <button key={p.id} type="button" className="co-row" onClick={() => onPick(p, referenceUnitPrice(p.priceSom, base))} aria-label={t('Qo‘shish: {name}', { name: p.name })}>
            <DishPic url={p.imageUrl} name={p.name} />
            <span className="co-txt"><b>{p.name}</b><small className="mono">{som(referenceUnitPrice(p.priceSom, base))}</small></span>
            <span className="co-ico"><Icon as={Plus} size={22} /></span>
          </button>
        ))}
      </div>
      <p className="fsheet-p">{t('Faqat hozir sotuvda bor taomlar ko‘rinadi.')}</p>
    </FlowSheet>
  );
}
