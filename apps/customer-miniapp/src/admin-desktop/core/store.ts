import { Api, type Result } from './api';
import { failText } from './errors';
import type { Host } from './host';
import { mergeProblems, NoticeBoard, type Merged, type Notice } from './problems';
import type { Attention, CourierBoard, Order, RestaurantPoint, RestaurantRow, Today } from './types';

export interface State {
  phase: 'starting' | 'login' | 'in';
  today: Today | null; attention: Attention | null; attentionAt: number;
  couriers: CourierBoard | null; points: RestaurantPoint[]; restaurants: RestaurantRow[];
  merged: Merged; notices: Notice[]; offline: boolean; active: boolean; version: string; autostart: boolean; server: string;
}

const NONE: Merged = { byOrder: new Map(), rest: [] };
const OFFLINE_AFTER = 3;

/** Asks the server every 5 seconds (problems) and 10 (orders, couriers), like the phone. The ticks come from the Windows side: a hidden page's own timers fall asleep. */
export class Store {
  state: State = { phase: 'starting', today: null, attention: null, attentionAt: 0, couriers: null, points: [], restaurants: [], merged: NONE, notices: [], offline: false, active: true, version: '', autostart: false, server: '' };
  readonly api: Api;
  private readonly subs = new Set<() => void>();
  private board = new NoticeBoard(null, () => undefined);
  private ticks = 0;
  private failures = 0;
  private busy = new Set<string>();
  private again = false;
  private session = 0;
  private openHandler: (n: Notice | null) => void = () => undefined;

  /** A courier's point from the live line: straight to the map, without drawing the whole screen again every second. */
  private courierHandler: (id: string, lat: number, lng: number) => void = () => undefined;

  constructor(readonly host: Host) { this.api = new Api(host, () => this.signedOut()); }

  subscribe = (fn: () => void): (() => void) => { this.subs.add(fn); return () => this.subs.delete(fn); };
  snapshot = (): State => this.state;
  onOpen(fn: (n: Notice | null) => void): void { this.openHandler = fn; }
  onCourier(fn: (id: string, lat: number, lng: number) => void): void { this.courierHandler = fn; }
  private set(p: Partial<State>): void { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()); }

  async start(): Promise<void> {
    this.host.listen(e => {
      if (e.event === 'tick') void this.tick();
      else if (e.event === 'active') { this.set({ active: e.active }); this.pushNotices(); if (e.active) void this.refresh(); }
      else if (e.event === 'courier') { if (this.state.phase === 'in') this.courierHandler(e.id, e.lat, e.lng); }
      else if (e.action === 'open') this.openNotice(e.key);
      else if (e.action === 'later') void this.laterNotice(e.key);
      else this.closeNotice(e.key);
    });
    const info = await this.host.info();
    this.board = new NoticeBoard(info.seenNews, keys => this.host.rememberNews(keys));
    this.set({ version: info.version, autostart: info.autostart, server: info.server ?? '', phase: info.signedIn ? 'in' : 'login' });
    if (info.signedIn) await this.refresh();
  }

  signedIn(): void { this.session++; this.failures = 0; this.set({ phase: 'in', offline: false }); void this.refresh(); }

  signedOut(): void {
    if (this.state.phase === 'login') return;
    this.session++;
    this.host.signOutLocal();
    this.board = new NoticeBoard(null, keys => this.host.rememberNews(keys));
    this.set({ phase: 'login', today: null, attention: null, couriers: null, points: [], restaurants: [], merged: NONE, notices: [] });
    this.host.notices([]);
  }

  private async tick(): Promise<void> {
    if (this.state.phase !== 'in') return;
    this.ticks++;
    this.pushNotices();
    await Promise.all([this.loadAttention(), ...(this.ticks % 2 ? [] : [this.loadToday(), this.loadCouriers()]), ...(this.ticks % 24 ? [] : [this.loadPlaces()])]);
  }

  async refresh(): Promise<void> { if (this.state.phase === 'in') await Promise.all([this.loadAttention(), this.loadToday(true), this.loadCouriers(), this.loadPlaces()]); }

  /** One question of a kind at a time; an answer that belongs to a session that is over is thrown away. */
  private async load<T>(name: string, path: string, use: (d: T) => void): Promise<void> {
    if (this.busy.has(name)) return;
    this.busy.add(name);
    const session = this.session;
    let r: Result<T>;
    try { r = await this.api.get<T>(path); } finally { this.busy.delete(name); }
    if (session !== this.session || this.state.phase !== 'in') return;
    if (r.ok) use(r.data);
    if (name === 'attention') {
      this.failures = r.ok ? 0 : this.failures + 1;
      const offline = this.failures >= OFFLINE_AFTER;
      if (offline !== this.state.offline) this.set({ offline });
    }
  }

  private loadAttention(): Promise<void> {
    return this.load<Attention>('attention', '/attention', a => {
      const now = Date.now();
      this.board.update(a.items, a.news ?? [], now);
      this.set({ attention: a, attentionAt: now, merged: mergeProblems(this.state.today?.active ?? [], a.items) });
      this.pushNotices();
    });
  }
  /** [force]: after an action the picture must be newer than the action, so a question already on its way is asked again. */
  private async loadToday(force = false): Promise<void> {
    if (this.busy.has('today')) { this.again ||= force; return; }
    await this.load<Today>('today', '/today', t => this.set({ today: t, merged: mergeProblems(t.active, this.state.attention?.items ?? []) }));
    if (this.again) { this.again = false; await this.loadToday(); }
  }
  private loadCouriers(): Promise<void> { return this.load<CourierBoard>('couriers', '/courier-board', couriers => this.set({ couriers })); }
  private async loadPlaces(): Promise<void> {
    await Promise.all([
      this.load<{ restaurants: RestaurantPoint[] }>('points', '/courier-points', d => this.set({ points: d.restaurants })),
      this.load<{ restaurants: RestaurantRow[] }>('restaurants', '/restaurants', d => this.set({ restaurants: d.restaurants })),
    ]);
  }

  /** While our window is in front the cards stand inside it; otherwise Windows shows them at the corner of the screen. */
  private pushNotices(): void {
    const list = this.board.current(Date.now());
    const same = list.length === this.state.notices.length && list.every((n, i) => n.key === this.state.notices[i]!.key);
    if (!same) this.set({ notices: list });
    this.host.notices(this.state.active ? [] : list);
  }
  openNotice(key: string): void {
    const n = this.state.notices.find(x => x.key === key);
    this.closeNotice(key);
    this.host.window('show');
    this.openHandler(n ?? null);
  }
  /** "Kördim" on a red card tells the server (quiet for a while, for everybody); an ordinary one just goes away. */
  async laterNotice(key: string): Promise<void> {
    const red = this.state.notices.find(n => n.key === key)?.red;
    this.closeNotice(key);
    if (red) await this.ack(key);
  }
  closeNotice(key: string): void { this.board.dismiss(key); this.pushNotices(); }

  /** null = done, otherwise the sentence to show. */
  async ack(key: string): Promise<string | null> { const r = await this.api.post('/attention/ack', { key }); await this.loadAttention(); return r.ok ? null : failText(r); }
  async resolve(key: string): Promise<string | null> {
    const r = await this.api.post('/attention/resolve', { key });
    await this.loadAttention();
    return r.ok || r.error === 'GONE' ? null : failText(r);
  }

  setAutostart(on: boolean): void { void this.host.autostart(on).then(autostart => this.set({ autostart })); }
  /** An order of any age: from the lists of today, otherwise asked by its code. */
  async findOrder(code: string): Promise<Order | null> {
    const here = this.orderByCode(code);
    if (here) return here;
    const r = await this.api.get<{ list: Order[] }>(`/orders?period=ALL&stage=ALL&limit=5&offset=0&q=${encodeURIComponent(code)}`);
    return r.ok ? r.data.list.find(o => o.code === code) ?? null : null;
  }
  orderByCode(code: string): Order | null { const t = this.state.today; return t?.active.find(o => o.code === code) ?? t?.list.find(o => o.code === code) ?? null; }
}
