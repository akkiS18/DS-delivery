import { useEffect, useRef, useState, type ReactNode } from 'react';
import { failText } from '../core/errors';
import { dayKey } from '../core/format';
import { ownPeriod, periodOf, periodText, stepPeriod, type Period, type Span } from '../core/period';
import type { Order } from '../core/types';
import type { Store } from '../core/store';
import { Icon, type IconName } from './icons';
import { IconButton, Kbd, Pick, useEsc, useKeys, type Call } from './parts';

/** What every part of "Pul" gets from its page. */
export interface MoneyKit {
  store: Store; on: boolean; say: (t: string) => void; onCall: (c: Call) => void; onOrder: (o: Order, chat: boolean) => void; onTicket: (id: string) => void;
  /** Asks the shared answers (queue, refunds, commission, cards) again. */
  reload: () => Promise<void>;
  /** The page's head line with the tabs; what is given stands at its right end. */
  bar: (right?: ReactNode) => JSX.Element;
}

/** Refusals that mean "typed wrong", not "the numbers on the screen are old": the question stays open with what was typed. */
const TYPED = new Set(['NOTE_INVALID', 'REFERENCE_INVALID', 'REFERENCE_USED', 'ACTION_INVALID', 'CARD_NUMBER_INVALID', 'HOLDER_INVALID', 'CARD_TAKEN', 'AMOUNT_INVALID', 'OPEN_PAYMENTS']);
/** Every mark is guarded on the server (one mark a day, one receipt a refund, one number a courier payment), so a second press after silence is safe. */
const NO_ANSWER = 'Javob kelmadi. Internetni tekşirib, yana bosing: ikki marta yozilmaydi.';
/**
 * One mark at a time. No answer (or a broken server) keeps the question open: nothing typed is lost. Any other refusal means somebody was faster or the sum moved:
 * the reason is said and the numbers are asked again.
 */
export function useAct(k: Door, after?: () => Promise<void>): { busy: boolean; error: string | null; clear: () => void; run: <T>(path: string, body: unknown, done: (d: T) => void, texts?: Record<string, string>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = useRef(false);
  return {
    busy, error, clear: () => setError(null),
    run: async <T,>(path: string, body: unknown, done: (d: T) => void, texts: Record<string, string> = {}): Promise<void> => {
      if (going.current) return;
      going.current = true; setBusy(true); setError(null);
      const r = await k.store.api.post<T>(path, body);
      if (r.ok) { done(r.data); await Promise.all([k.reload(), after?.()]); }
      else {
        const text = (r.status === 0 && NO_ANSWER) || texts[r.error ?? ''] || failText(r);
        if (r.status === 0 || r.status >= 500 || r.status === 429 || r.status === 400 || TYPED.has(r.error ?? '')) setError(text);
        else { k.say(text); await Promise.all([k.reload(), after?.()]); }
      }
      going.current = false; setBusy(false);
    },
  };
}
type Door = { store: Store; say: (t: string) => void; reload: () => Promise<void> };

const DOUBLE_CLICK_MS = 350;
/** The one button that writes a money mark down. It is pressed twice: the second time it says the sum. [hot] = Enter presses it, wherever the cursor stands. */
export function Sure({ text, sure, onGo, on, disabled = false, busy = false, hot = false, warn, icon = 'check' }: {
  text: string; sure: string; onGo: () => void; on: boolean; disabled?: boolean; busy?: boolean; hot?: boolean; warn?: string; icon?: IconName;
}): JSX.Element {
  const [armed, setArmed] = useState(0);
  useEsc(on && armed > 0, () => { setArmed(0); return true; });
  useEffect(() => { if (disabled) setArmed(0); }, [disabled]);
  const press = (): void => {
    if (disabled || busy) return;
    if (!armed) { setArmed(Date.now()); return; }
    if (Date.now() - armed < DOUBLE_CLICK_MS) return; // a double click is one decision, not two
    setArmed(0); onGo();
  };
  useKeys(on && hot, e => {
    if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    const button = e.target instanceof HTMLElement ? e.target.closest('button, select, textarea') : null;
    if (button && !button.matches('.task[aria-current=true]')) return; // Enter on another button is that button
    e.preventDefault(); press();
  });
  return (
    <div className="surely" data-armed={armed > 0}>
      {armed > 0 && warn && <p>{warn}</p>}
      <div className="row">
        <button type="button" className="btn primary big grow" disabled={disabled || busy} onClick={press}><Icon n={icon} s={19} />{busy ? 'Kuting…' : armed ? sure : text}{hot && !busy && <Kbd>Enter</Kbd>}</button>
        {armed > 0 && !busy && <button type="button" className="btn big" onClick={() => setArmed(0)}>Orqaga</button>}
      </div>
    </div>
  );
}

export function CopyBox({ label, value, copy, k, children }: { label: string; value: string; copy: string; k: { store: Store }; children?: ReactNode }): JSX.Element {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 2500); return () => clearTimeout(t); }, [done]);
  return (
    <div className="copybox"><span className="what sel"><span>{label}</span><strong>{value}</strong></span>{children}
      <button type="button" className="btn" aria-label={`${label}: nusxa`} onClick={() => { k.store.host.copy(copy); setDone(true); }}><Icon n={done ? 'check' : 'copy'} s={17} />{done ? 'Olindi' : 'Nusxa'}</button></div>
  );
}

export const Tile = ({ label, value, hint, tone = '' }: { label: string; value: string; hint?: string; tone?: string }): JSX.Element => <div className="tile" data-tone={tone}><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;

export const Empty = ({ error, wait, title, text }: { error: string | null; wait: boolean; title: string; text: string }): JSX.Element => <p className="empty mid">{error ?? (wait ? 'Yuklanmoqda…' : <><b>{title}</b>{text}</>)}</p>;

export async function saveFile(k: { store: Store; say: (t: string) => void }, name: string, text: string): Promise<void> {
  const r = await k.store.host.save(name, text);
  if (r !== 'cancelled') k.say(r === 'saved' ? 'Jadval faylga saqlandi' : 'Fayl saqlanmadi. Boşqa papkani tanlab köring.');
}

/** An order opened from a money page: it stands on the map, Esc comes back here. */
export async function openOrder(k: MoneyKit, code: string, chat = false): Promise<void> {
  const o = await k.store.findOrder(code);
  if (o) k.onOrder(o, chat); else k.say(`${code}: buyurtma oçilmadi`);
}

const SPANS: ReadonlyArray<readonly [Span, string]> = [['DAY', 'Kun'], ['WEEK', 'Hafta'], ['MONTH', 'Oy'], ['OWN', 'Tanlangan kunlar']];
export function PeriodPick({ p, onPick, all = false }: { p: Period; onPick: (p: Period) => void; all?: boolean }): JSX.Element {
  const today = dayKey();
  const input = useRef<HTMLInputElement>(null);
  const next = stepPeriod(p, 1);
  const go = (dir: 1 | -1): void => { const x = stepPeriod(p, dir); if (x) onPick(x); };
  return (
    <div className="period"><Pick label="Davr" bare value={p.span} list={all ? [...SPANS, ['ALL', 'Boşidan beri']] : SPANS} onPick={v => onPick(v === 'ALL' ? { ...p, span: 'ALL' } : periodOf(v as Span, p.span === 'ALL' ? periodOf('WEEK') : p))} />
      {p.span === 'OWN' ? <div className="day own">{(['from', 'to'] as const).map(side => <input key={side} type="date" aria-label={side === 'from' ? 'Boşi' : 'Oxiri'} max={today} value={p[side]} onChange={e => { if (e.target.value) onPick(side === 'from' ? ownPeriod(e.target.value, p.to < e.target.value ? e.target.value : p.to) : ownPeriod(p.from > e.target.value ? e.target.value : p.from, e.target.value)); }} />)}</div>
        : p.span !== 'ALL' && <div className="day"><IconButton n="left" label="Oldingisi" onClick={() => go(-1)} />
          <label onClick={() => p.span === 'DAY' && input.current?.showPicker?.()}><Icon n="calendar" s={17} /><b>{periodText(p)}</b>
            {p.span === 'DAY' && <input ref={input} type="date" tabIndex={-1} aria-label="Kun" max={today} value={p.from} onChange={e => { if (e.target.value && e.target.value <= today) onPick({ span: 'DAY', from: e.target.value, to: e.target.value }); }} />}</label>
          <button type="button" className="icon" aria-label="Keyingisi" title="Keyingisi" disabled={!next} onClick={() => go(1)}><Icon n="right" s={18} /></button></div>}
    </div>
  );
}
