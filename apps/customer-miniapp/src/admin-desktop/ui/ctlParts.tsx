import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Result } from '../core/api';
import { failText } from '../core/errors';
import type { Method, Picture } from '../core/host';
import type { Store } from '../core/store';
import { Icon, type IconName } from './icons';
import { CopyBox } from './moneyParts';
import { Avatar, IconButton, useEsc } from './parts';

/** What the pages of couriers, restaurants, offers and settings get. */
export interface Kit { store: Store; on: boolean; say: (t: string) => void }

const NO_ANSWER = 'Javob kelmadi. Internetni tekşirib, yana bosing.';
/** After silence something new may already stand in the list: pressing again blindly would make a second one. */
export const MAYBE_MADE = 'Javob kelmadi. Avval röyxatni qarang: qöşilgan bölişi mumkin.';
/** One change at a time. Every refusal is said where the question stands, nothing typed is lost; [reload] asks the lists again in both cases. */
export function useSend(store: Store, reload?: () => Promise<unknown> | void): {
  busy: boolean; error: string | null; clear: () => void; fail: (t: string) => void;
  send: <T>(method: Method, path: string, body: unknown, done: (d: T) => void, texts?: Record<string, string>) => Promise<boolean>;
  upload: <T>(path: string, p: Picture, done: (d: T) => void) => Promise<boolean>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = useRef(false);
  const run = async <T,>(ask: () => Promise<Result<T>>, done: (d: T) => void, texts: Record<string, string>): Promise<boolean> => {
    if (going.current) return false;
    going.current = true; setBusy(true); setError(null);
    const r = await ask();
    if (r.ok) done(r.data); else setError((r.status === 0 && (texts.NO_ANSWER ?? NO_ANSWER)) || texts[r.error ?? ''] || failText(r));
    await reload?.();
    going.current = false; setBusy(false);
    return r.ok;
  };
  return {
    busy, error, clear: () => setError(null), fail: setError,
    send: <T,>(method: Method, path: string, body: unknown, done: (d: T) => void, texts: Record<string, string> = {}) => run<T>(() => store.api.send<T>(method, path, body), done, texts),
    upload: <T,>(path: string, p: Picture, done: (d: T) => void) => run<T>(() => store.api.upload<T>(path, p), done, {}),
  };
}

/** A question or a small form in the middle of the window. Enter = the named button, unless it takes something away. */
export function Dialog({ title, text, go, danger = false, busy = false, disabled = false, error, wide = false, onGo, onClose, children, back = 'Orqaga' }: {
  title: string; text?: ReactNode; go?: string; danger?: boolean; busy?: boolean; disabled?: boolean; error?: string | null; wide?: boolean; onGo?: () => void; onClose: () => void; children?: ReactNode; back?: string | null;
}): JSX.Element {
  const box = useRef<HTMLDialogElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    (d.querySelector<HTMLElement>('.fields input, .fields textarea') ?? (danger ? no.current : ok.current) ?? no.current)?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEsc(true, () => { if (!busy && back) onClose(); return true; });
  return createPortal(
    <dialog ref={box} className={`dialog${wide ? ' wide' : ''}`} aria-label={title} onCancel={e => e.preventDefault()}>
      <form onSubmit={e => { e.preventDefault(); if (!busy && !disabled) onGo?.(); }}>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
        {children && <div className="fields">{children}</div>}
        {error && <div className="fail" role="alert">{error}</div>}
        <div className="row">{back && <button type="button" ref={no} className="btn" disabled={busy} onClick={onClose}>{back}</button>}<span className="gap" />
          {go && <button type="submit" ref={ok} className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy || disabled}>{busy ? 'Kuting…' : go}</button>}</div>
      </form>
    </dialog>, document.querySelector('.app')!);
}

export interface Question { title: string; text: string; go: string; danger?: boolean; done: string; call: readonly [method: Method, path: string, body?: unknown]; texts?: Record<string, string> }
/** The usual yes or no before something changes: ask({...}) and put `node` on the page. */
export function useAsk(k: Kit, reload?: () => Promise<unknown> | void): { ask: (q: Question) => void; node: JSX.Element | null } {
  const [q, setQ] = useState<Question | null>(null);
  const act = useSend(k.store, reload);
  return {
    ask: x => { act.clear(); setQ(x); },
    node: q && <Dialog title={q.title} text={q.text} go={q.go} danger={q.danger} busy={act.busy} error={act.error} onClose={() => setQ(null)}
      onGo={() => void act.send(q.call[0], q.call[1], q.call[2], () => { k.say(q.done); setQ(null); }, q.texts)} />,
  };
}

/** A password or a code that the server tells only once. It goes away only by its own button. */
export interface Secret { title: string; rows: Array<readonly [label: string, value: string]>; copy: string; note: string }
export const SecretDialog = ({ k, s, onDone }: { k: Kit; s: Secret; onDone: () => void }): JSX.Element => (
  <Dialog title={s.title} back={null} go="Yozib oldim" onGo={onDone} onClose={onDone}>
    {s.rows.map(([label, value]) => <CopyBox key={label} label={label} value={value} copy={value} k={k} />)}
    {s.rows.length > 1 && <AllCopy k={k} text={s.copy} />}
    <p className="note">{s.note}</p>
  </Dialog>
);
function AllCopy({ k, text }: { k: Kit; text: string }): JSX.Element {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn wide" onClick={() => { k.store.host.copy(text); setDone(true); }}><Icon n={done ? 'check' : 'copy'} s={17} />{done ? 'Nusxa olindi' : 'Hammasidan nusxa'}</button>;
}

export function Field({ label, value, onChange, hint, error, max = 200, type = 'text', area = false, placeholder, unit }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string | null; max?: number; type?: 'text' | 'tel'; area?: boolean; placeholder?: string; unit?: string;
}): JSX.Element {
  const common = { 'aria-label': label, value, placeholder, maxLength: max, 'aria-invalid': Boolean(error) };
  return (
    <label className="fld" data-bad={Boolean(error)}><span>{label}</span>
      {area ? <textarea rows={2} {...common} onChange={e => onChange(e.target.value)} /> : <span className="unit"><input type={type} {...common} onChange={e => onChange(e.target.value)} />{unit && <i>{unit}</i>}</span>}
      {(error || hint) && <small>{error || hint}</small>}</label>
  );
}

export function Chips<V extends string | number>({ label, list, value, onPick, disabled = false }: { label: string; list: ReadonlyArray<readonly [V, string]>; value: V | null; onPick: (v: V) => void; disabled?: boolean }): JSX.Element {
  return <div className="chips" role="radiogroup" aria-label={label}>{list.map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={v === value} disabled={disabled} onClick={() => onPick(v)}>{t}</button>)}</div>;
}

/** A switch that only asks: it turns when the server has said yes. */
export const Switch = ({ label, on, disabled = false, onFlip }: { label: string; on: boolean; disabled?: boolean; onFlip: (on: boolean) => void }): JSX.Element =>
  <input type="checkbox" role="switch" aria-label={label} checked={on} disabled={disabled} onClick={e => e.stopPropagation()} onChange={e => onFlip(e.target.checked)} />;

export const Dot = ({ tone, children }: { tone: string; children: ReactNode }): JSX.Element => <span className="dot" data-tone={tone}>{children}</span>;

export const Tabs = <V extends string>({ label, list, value, onPick }: { label: string; list: ReadonlyArray<readonly [V, string]>; value: V; onPick: (v: V) => void }): JSX.Element =>
  <div className="tabs2" role="tablist" aria-label={label}>{list.map(([v, t]) => <button key={v} type="button" role="tab" aria-selected={v === value} onClick={() => onPick(v)}>{t}</button>)}</div>;

// ---------------------------------------------------------------- pictures
/** A public picture stands on the server itself; a name's first letter while there is none. */
export function Photo({ k, url, name, s = 44, icon }: { k: Kit; url: string | null; name: string; s?: number; icon?: IconName }): JSX.Element {
  const [bad, setBad] = useState<string | null>(null);
  if (!url || bad === url) return icon ? <span className="ava sq" style={{ width: s, height: s }} aria-hidden="true"><Icon n={icon} s={Math.round(s / 2)} /></span> : <Avatar name={name} s={s} />;
  return <img className="photo" style={{ width: s, height: s }} alt={name} src={url.startsWith('data:') ? url : k.store.state.server + url} onError={() => setBad(url)} />;
}

const SIDE = 1280, MAX_BYTES = 900_000;
/** Shrinks what was chosen the way the phone does (1280 px, under 900 KB). [cutout] keeps the see-through background and refuses a picture without one. */
export async function preparePicture(file: Blob, cutout = false): Promise<Picture | 'solid' | 'broken'> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return 'broken'; }
  const type = cutout ? 'image/webp' : 'image/jpeg';
  for (let side = Math.min(SIDE, Math.max(bmp.width, bmp.height)), quality = 0.86; side >= 200; side = Math.round(side * 0.85), quality = Math.max(0.6, quality - 0.06)) {
    const scale = side / Math.max(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    const g = c.getContext('2d')!;
    if (!cutout) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(bmp, 0, 0, c.width, c.height);
    if (cutout && !seeThrough(g.getImageData(0, 0, c.width, c.height).data)) return 'solid';
    const blob = await new Promise<Blob | null>(done => c.toBlob(done, type, quality));
    if (!blob || blob.type !== type) return 'broken';
    if (blob.size <= MAX_BYTES) return { type, data: (await asDataUrl(blob)).split(',')[1]! };
  }
  return 'broken';
}
const seeThrough = (px: Uint8ClampedArray): boolean => { let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i]! < 128) n++; return n > px.length / 4 / 50; };
const asDataUrl = (b: Blob): Promise<string> => new Promise((done, bad) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = bad; r.readAsDataURL(b); });
export const PICTURE_TEXT = { broken: 'Rasmni öqib bölmadi. Boşqa rasm tanlang.', solid: 'Rasm foni olib taşlanmagan. Foni şaffof PNG yoki WebP tanlang.' } as const;

/** Chooses a file, shrinks it and sends it. The reason of a refusal stands under the button. */
export function PictureButton({ k, path, text, cutout = false, done, onDone, icon = 'picture' }: { k: Kit; path: string; text: string; cutout?: boolean; done: string; onDone: () => Promise<unknown> | void; icon?: IconName }): JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const act = useSend(k.store, onDone);
  const pick = async (f: File | undefined): Promise<void> => {
    if (input.current) input.current.value = '';
    if (!f) return;
    act.clear();
    const p = await preparePicture(f, cutout);
    if (typeof p === 'string') { act.fail(PICTURE_TEXT[p]); return; }
    await act.upload(path, p, () => k.say(done));
  };
  return (
    <span className="picbtn"><button type="button" className="btn" disabled={act.busy} onClick={() => input.current?.click()}><Icon n={icon} s={17} />{act.busy ? 'Kuting…' : text}</button>
      <input ref={input} type="file" hidden accept={cutout ? 'image/png,image/webp' : 'image/*'} onChange={e => void pick(e.target.files?.[0])} />{act.error && <small role="alert">{act.error}</small>}</span>
  );
}

export const Head = ({ children, onClose }: { children: ReactNode; onClose?: () => void }): JSX.Element => <header>{children}{onClose && <IconButton n="x" label="Yopiş" onClick={onClose} />}</header>;
/** The line at the top when an old picture stands on the screen. */
export const Old = ({ error }: { error: string | null }): JSX.Element | null => (error ? <span className="hintline bad">{error}</span> : null);
