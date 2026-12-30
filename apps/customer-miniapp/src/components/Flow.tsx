import { ArrowLeft, ArrowRight, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { mediaUrl } from '../lib/platform';
import { haptic, pushBackHandler } from '../lib/telegram';
import { t } from '../i18n';
import { CottonPattern } from './CottonPattern';
import { SmoothImage } from './SmoothImage';
import { Icon } from './ui';

/**
 * Building blocks of the ordering flow: basket -> checkout -> payment -> order status -> delivered (design approved by the owner 2026-12-22).
 * These screens have no tab bar and carry their own colours (src/flow.css, everything under .flow).
 */
export function FlowHead({ back, title, sub, right, green }: { back: () => void; title?: string; sub?: string; right?: ReactNode; green?: boolean }) {
  return (
    <header className={`fhead ${green ? 'green' : ''}`}>
      <button type="button" className="fback" onClick={back} aria-label={t('Ortga')}><Icon as={ArrowLeft} size={23} /></button>
      <div className="fhead-mid">
        {title ? <h1 className="ellipsis">{title}</h1> : null}
        {sub ? <p className="ellipsis">{sub}</p> : null}
      </div>
      <div className="fhead-right">{right}</div>
    </header>
  );
}

/** The panel with the screen's one next step, always in sight at the bottom. Publishes its height so the page can be scrolled clear of it. */
export function FlowBar({ raised, children }: { raised?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!el) return;
    const publish = () => root.style.setProperty('--cartbar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    publish();
    if (typeof ResizeObserver === 'undefined') return () => root.style.removeProperty('--cartbar-h');
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty('--cartbar-h'); };
  }, []);
  return <div className={`fbar ${raised ? 'raised' : ''}`} ref={ref}>{children}</div>;
}

/** go = the filled button; next = leads to the missing answer; wait = something is still missing; white = on a green screen. */
export type FlowTone = 'go' | 'next' | 'wait' | 'white';
export function FlowButton({ tone = 'go', icon, iconEnd, label, sum, busy, disabled, onClick }: {
  tone?: FlowTone; icon?: LucideIcon; iconEnd?: LucideIcon; label: string; sum?: string | undefined; busy?: boolean; disabled?: boolean; onClick?: () => void;
}) {
  const split = Boolean(sum) || tone === 'next';
  return (
    <button type="button" className={`fbtn ${tone} ${split ? 'split' : ''}`} disabled={disabled || busy} aria-busy={busy || undefined}
      onClick={() => { haptic.tap(); onClick?.(); }}>
      {busy ? <span className="fspin" aria-hidden /> : icon ? <Icon as={icon} size={21} /> : null}
      <span>{label}</span>
      {sum && !busy ? <span className="mono fbtn-sum">{sum}</span> : null}
      {tone === 'next' && !sum ? <Icon as={ArrowRight} size={21} /> : iconEnd && !busy ? <Icon as={iconEnd} size={20} /> : null}
    </button>
  );
}

export function FlowLink({ icon, label, bad, busy, href, onClick }: { icon?: LucideIcon; label: string; bad?: boolean; busy?: boolean; href?: string; onClick?: () => void }) {
  const cls = `flink ${bad ? 'bad' : ''}`;
  const body = <>{icon ? <Icon as={icon} size={19} /> : null}<span>{label}</span></>;
  return href
    ? <a className={cls} href={href}>{body}</a>
    : <button type="button" className={cls} disabled={busy} onClick={() => { haptic.tap(); onClick?.(); }}>{body}</button>;
}

/** Two quiet round buttons side by side (call the restaurant, write to support, open the map). */
export function FlowQuick({ items }: { items: Array<{ icon: LucideIcon; label: string; href?: string | undefined; onClick?: () => void } | null> }) {
  const shown = items.filter(i => i !== null);
  if (shown.length === 0) return null;
  return (
    <div className="fquick">
      {shown.map(i => (i.href
        ? <a key={i.label} href={i.href}><Icon as={i.icon} size={20} /><span>{i.label}</span></a>
        : <button key={i.label} type="button" onClick={() => { haptic.tap(); i.onClick?.(); }}><Icon as={i.icon} size={20} /><span>{i.label}</span></button>))}
    </div>
  );
}

/** A dish's picture; without one (or when it fails to load) the first letter of its name on a calm tile. */
export function DishPic({ url, name, className = '', width = 320 }: { url: string | null | undefined; name: string; className?: string; width?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  const src = url && !failed ? mediaUrl(url, width) : null;
  return src
    ? <SmoothImage className={`dpic ${className}`} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className={`dpic none ${className}`} aria-hidden>{([...name.trim()][0] ?? '').toUpperCase()}</span>;
}

/** A full green screen: payment, "your money arrived", "the courier is at the door". */
export function GreenScreen({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="flow fgreen">
      <div className="fgreen-pattern" aria-hidden><CottonPattern id={id} /></div>
      {children}
    </div>
  );
}

const R = 148;
const C = 2 * Math.PI * R;
/** The big round picture of the status screens. `part` = how much of the ring is filled; null = work in progress, no promise about time (the ring turns). */
export function RingArt({ part, children }: { part: number | null; children: ReactNode }) {
  return (
    <div className="fring">
      <svg viewBox="0 0 318 318" aria-hidden className={part === null ? 'turning' : ''}>
        <circle cx="159" cy="159" r={R} className="fring-track" />
        <circle cx="159" cy="159" r={R} className="fring-part" strokeDasharray={`${Math.round(C * (part ?? 0.24))} ${Math.round(C)}`} transform="rotate(-90 159 159)" />
      </svg>
      <div className="fring-in">{children}</div>
    </div>
  );
}
export function IconArt({ icon, tone = 'acc' }: { icon: LucideIcon; tone?: 'acc' | 'soft' | 'bad' }) {
  const Glyph = icon;
  return <div className={`fart ${tone}`}><Glyph size={96} strokeWidth={1.5} aria-hidden focusable={false} /></div>;
}

/** A bottom sheet of the flow. The first field or button gets no automatic focus: on phones that would throw the keyboard up. */
/** `head` replaces the plain title row (the title stays the dialog's name). */
export function FlowSheet({ title, head, onClose, children }: { title: string; head?: ReactNode; onClose: () => void; children: ReactNode }) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    const offBack = pushBackHandler(() => close.current()); // the phone's back button closes the sheet before leaving the screen
    return () => { window.removeEventListener('keydown', onKey); offBack(); };
  }, []);
  return (
    <div className="sheet-back" onClick={onClose} role="presentation">
      <div className="fsheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        {head ?? <div className="fsheet-head"><h2>{title}</h2></div>}
        {children}
      </div>
    </div>
  );
}
