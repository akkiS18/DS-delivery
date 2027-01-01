import { useEffect, useRef, useState } from 'react';
import { phoneText, som } from '../core/format';
import { finishedLine, modeText, roadOf } from '../core/road';
import { askServer, findOrders, findRestaurants } from '../core/search';
import type { State, Store } from '../core/store';
import type { CustomerRow, Order, RestaurantRow } from '../core/types';
import { Icon, type IconName } from './icons';
import { Kbd } from './parts';

export interface Command { name: string; words: string; icon: IconName; run: () => void }
interface Hit { key: string; group: string; icon: IconName; title: string; sub: string; run: () => void }

export function Search({ store, s, commands, onOrder, onRestaurant, onCustomer, onClose }: {
  store: Store; s: State; commands: Command[]; onOrder: (o: Order) => void; onRestaurant: (r: RestaurantRow) => void; onCustomer: (c: CustomerRow) => void; onClose: () => void;
}): JSX.Element {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [far, setFar] = useState<{ q: string; customers: CustomerRow[]; orders: Order[]; failed: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const query = q.trim();
  useEffect(() => {
    setAt(0);
    if (!askServer(query)) { setFar(null); return; }
    let live = true;
    const t = setTimeout(() => void (async () => {
      const e = encodeURIComponent(query.slice(0, 60));
      const [c, o] = await Promise.all([store.api.get<{ customers: CustomerRow[] }>(`/customers?q=${e}`), store.api.get<{ list: Order[] }>(`/orders?period=ALL&stage=ALL&limit=8&offset=0&q=${e}`)]);
      if (live) setFar({ q: query, customers: c.ok ? c.data.customers : [], orders: o.ok ? o.data.list : [], failed: !c.ok && !o.ok });
    })(), 250);
    return () => { live = false; clearTimeout(t); };
  }, [query, store]);

  const here = findOrders([...(s.today?.active ?? []), ...(s.today?.list ?? [])], query);
  const line = (o: Order): string => `${o.stage === 'IN_PROGRESS' ? roadOf(o, null, null, Date.now())?.title ?? modeText(o.delivery.mode) : finishedLine(o)}, ${som(o.totalSom)}`;
  const order = (o: Order, group: string): Hit => ({ key: `o${o.code}`, group, icon: 'list', title: `${o.code}, ${o.restaurantName}`, sub: line(o), run: () => onOrder(o) });
  const words = query.toLowerCase();
  const hits: Hit[] = [
    ...here.map(o => order(o, 'Buyurtmalar')),
    ...findRestaurants(s.restaurants, query).map((r): Hit => ({ key: `r${r.id}`, group: 'Restoranlar', icon: 'shop', title: r.name, sub: `${r.isPaused ? 'Hozir yopiq' : 'Oçiq'}${r.phone ? `, ${phoneText(r.phone)}` : ', telefoni kiritilmagan'}`, run: () => onRestaurant(r) })),
    ...(far?.customers ?? []).slice(0, 5).map((c): Hit => ({ key: `c${c.id}`, group: 'Mijozlar', icon: 'user', title: c.name ?? 'Ismi yozilmagan', sub: [c.phone ? phoneText(c.phone) : 'telefoni yöq', c.blocked ? 'bloklangan' : !c.cashAllowed ? 'naqd oçiq emas' : ''].filter(Boolean).join(', '), run: () => onCustomer(c) })),
    ...(far?.orders ?? []).filter(o => !here.some(h => h.code === o.code)).slice(0, 6).map(o => order(o, 'Eski buyurtmalar')),
    ...commands.filter(c => !words || c.words.includes(words) || c.name.toLowerCase().includes(words)).map((c): Hit => ({ key: c.name, group: 'Buyruqlar', icon: c.icon, title: c.name, sub: '', run: c.run })),
  ];
  const cur = Math.min(at, hits.length - 1);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  const run = (h: Hit | undefined): void => { if (h) { onClose(); h.run(); } };
  const loading = askServer(query) && far?.q !== query;
  return (
    <div className="veil" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="search" role="dialog" aria-label="Qidiruv" aria-modal="true">
        <div className="field"><Icon n="search" s={22} />
          <input autoFocus role="combobox" aria-expanded="true" aria-controls="hits" aria-label="Qidiruv" placeholder="Kod, telefon, ism yoki restoran" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(cur + 1, hits.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); run(hits[cur]); }
              else if (e.key === 'Tab') e.preventDefault();
            }} /><Kbd>Esc</Kbd></div>
        <div className="hits" id="hits" role="listbox" ref={list}>
          {hits.map((h, i) => <div key={h.key}>{h.group !== hits[i - 1]?.group && <h2>{h.group}</h2>}
            <button type="button" role="option" aria-selected={i === cur} tabIndex={-1} onMouseMove={() => { if (i !== cur) setAt(i); }} onClick={() => run(h)}><span className="mark"><Icon n={h.icon} s={18} /></span><span className="what"><b>{h.title}</b>{h.sub && <span>{h.sub}</span>}</span>{i === cur && <Kbd>Enter</Kbd>}</button></div>)}
          {!hits.length && !loading && <p className="empty">{far?.failed ? 'Internet yöq. Faqat ekrandagi buyurtmalardan qidirildi.' : 'Heç narsa topilmadi. Telefonning kamida 5 raqamini yoki ismni yozing.'}</p>}
          {loading && <p className="empty">Serverdan qidirilmoqda…</p>}
        </div>
        <footer><Kbd>↑↓</Kbd> tanlaş <Kbd>Enter</Kbd> oçiş</footer>
      </div>
    </div>
  );
}
