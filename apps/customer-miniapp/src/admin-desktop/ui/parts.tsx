import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Result } from '../core/api';
import { failText } from '../core/errors';
import { dialable, phoneText } from '../core/format';
import type { Host } from '../core/host';
import type { Notice } from '../core/problems';
import { qrMatrix, qrPath } from '../core/qr';
import { Icon, type IconName } from './icons';

export const Kbd = ({ children }: { children: ReactNode }): JSX.Element => <kbd>{children}</kbd>;

export function IconButton({ n, label, onClick, s = 18, className = '' }: { n: IconName; label: string; onClick: () => void; s?: number; className?: string }): JSX.Element {
  return <button type="button" className={`icon ${className}`} aria-label={label} title={label} onClick={onClick}><Icon n={n} s={s} /></button>;
}

/** A second hand for the waiting times on the screen. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return now;
}

export interface Call { name: string; phone: string }
/** The computer cannot call (owner decision 2026-12-30): the phone's camera reads this and dials. */
export function QrCard({ call, host, onClose }: { call: Call; host: Host; onClose: () => void }): JSX.Element {
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const number = dialable(call.phone);
  const m = qrMatrix(`tel:${number}`);
  useEffect(() => { setCopied(false); box.current?.focus(); }, [call]);
  return (
    <div className="qr float" role="dialog" aria-label="Qönğiroq uçun QR kod" tabIndex={-1} ref={box}>
      <header><b>{call.name}</b><IconButton n="x" label="Yopiş" onClick={onClose} /></header>
      {m && <svg viewBox={`-2 -2 ${m.length + 4} ${m.length + 4}`} role="img" aria-label="Telefon raqamining QR kodi" shapeRendering="crispEdges"><path d={qrPath(m)} /></svg>}
      <strong>{phoneText(call.phone)}</strong>
      <p>Telefon kamerasini tuting, raqam özi teriladi</p>
      <button type="button" className="btn wide" onClick={() => { host.copy(number); setCopied(true); }}><Icon n={copied ? 'check' : 'copy'} s={18} />{copied ? 'Nusxa olindi' : 'Raqamdan nusxa'}</button>
    </div>
  );
}

/** The same card as the Windows one (ToastWindow.xaml) while our own window is in front. The red ones are not repeated here: they already stand first in the list. */
export function Notices({ list, onOpen, onLater, onClose }: { list: Notice[]; onOpen: (k: string) => void; onLater: (k: string) => void; onClose: (k: string) => void }): JSX.Element {
  return (
    <div className="notices" role="status">
      {list.map(n => (
        <div key={n.key} className={`notice float${n.red ? ' red' : ''}`}>
          <span className="mark"><Icon n={n.icon} s={18} /></span>
          <div className="text"><b>{n.title}</b><span>{n.detail}</span></div>
          <IconButton n="x" label="Yopiş" onClick={() => onClose(n.key)} />
          <div className="row">
            <button type="button" className="btn primary" onClick={() => onOpen(n.key)}>{n.chat ? 'Çatni oçiş' : n.orderCode ? 'Buyurtmani oçiş' : 'Köriş'}</button>
            <button type="button" className="btn" onClick={() => onLater(n.key)}>{n.red ? 'Kördim' : 'Keyin'}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function WindowButtons({ host }: { host: Host }): JSX.Element {
  return (
    <span className="winbtns">
      <button type="button" aria-label="Kiçraytiriş" tabIndex={-1} onClick={() => host.window('min')}><Icon n="min" s={16} /></button>
      <button type="button" aria-label="Kattalaştiriş" tabIndex={-1} onClick={() => host.window('max')}><Icon n="max" s={14} /></button>
      <button type="button" aria-label="Yopiş" className="close" tabIndex={-1} onClick={() => host.window('close')}><Icon n="x" s={16} /></button>
    </span>
  );
}

export const Avatar = ({ name, s = 36 }: { name: string | null; s?: number }): JSX.Element => <span className="ava" style={{ width: s, height: s }} aria-hidden="true">{(name?.trim()[0] ?? '?').toUpperCase()}</span>;

/** What Esc closes first: the thing opened last. true = something was closed. */
const closers: Array<{ current: () => boolean }> = [];
export const closeTop = (): boolean => [...closers].reverse().some(c => c.current());
export function useEsc(on: boolean, close: () => boolean): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => { if (!on) return; closers.push(ref); return () => { closers.splice(closers.indexOf(ref), 1); }; }, [on]);
}

/** Keys of a page that is on the screen; [typing] = the cursor stands in a field. */
export function useKeys(on: boolean, fn: (e: KeyboardEvent, typing: boolean) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    const f = (e: KeyboardEvent): void => { if (!document.querySelector('.veil, dialog[open]')) ref.current(e, e.target instanceof HTMLElement && Boolean(e.target.closest('input, textarea, select'))); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [on]);
}

/** Asks [path] now, on every change of it and every [everyMs]; an answer to an older question is thrown away. path null = nothing to ask. */
export function usePoll<T>(get: (path: string) => Promise<Result<T>>, path: string | null, everyMs: number, on: boolean): { data: T | null; error: string | null; status: number; reload: () => Promise<void> } {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null; status: number }>({ path: null, data: null, error: null, status: 0 });
  const asked = useRef(0);
  const load = async (): Promise<void> => {
    if (!path) return;
    const n = ++asked.current;
    const r = await get(path);
    if (n !== asked.current) return;
    setState(x => (r.ok ? { path, data: r.data, error: null, status: 200 } : { path, data: x.path === path ? x.data : null, error: failText(r), status: r.status }));
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!on || !path) return;
    void loadRef.current();
    const t = everyMs ? setInterval(() => void loadRef.current(), everyMs) : undefined;
    return () => { asked.current++; clearInterval(t); };
  }, [path, everyMs, on]);
  const mine = state.path === path;
  return { data: mine ? state.data : null, error: mine ? state.error : null, status: mine ? state.status : 0, reload: () => loadRef.current() };
}

/** A filter that looks like the mockup and behaves like the system's own list. */
export function Pick({ label, value, list, onPick, icon, bare = false }: { bare?: boolean; label: string; value: string; list: ReadonlyArray<readonly [string, string]>; onPick: (v: string) => void; icon?: IconName }): JSX.Element {
  return (
    <label className="pick" data-any={list[0]?.[0] === value}>{icon ? <Icon n={icon} s={17} /> : !bare && <span>{label}</span>}<b>{list.find(x => x[0] === value)?.[1] ?? 'tanlang'}</b><Icon n="down" s={16} />
      <select aria-label={label} value={value} onChange={e => onPick(e.target.value)}>{!list.some(x => x[0] === value) && <option value={value} disabled>tanlang</option>}{list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
  );
}
