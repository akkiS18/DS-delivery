import { useRef, useState, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { FlowButton, FlowSheet } from './Flow';
import { Icon } from './ui';
import { som } from '../lib/format';
import { haptic } from '../lib/telegram';
import type { LineWeight } from '../lib/types';
import { fitValue, gramsText, limitsOf, looseName, pieceGrams, piecePrice, stepValue } from '../lib/weight';
import { t } from '../i18n';

const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const weightText = (g: number): string => gramsText(g, { kg: t('kg'), g: t('g') });
const QUICK: Record<LineWeight['by'], number[]> = { g: [200, 500, 1000, 2000], s: [5000, 10_000, 20_000, 50_000] };

/** "Banan": how much of it, in grams or for a sum (approved mockup 2026-12-30). The other value is always shown next to the chosen one. */
export function WeightSheet({ name, start, picture, onClose, onDone }: { name: string; start: LineWeight; picture?: ReactNode; onClose: () => void; onDone: (w: LineWeight) => void }) {
  const [w, setW] = useState<LineWeight>(start);
  const [typing, setTyping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { min, max } = limitsOf(w);
  const low = w.value < min, high = w.value > max;
  const good = { ...w, value: fitValue(w) };
  const say = (by: LineWeight['by'], v: number) => (by === 'g' ? weightText(v) : som(v));
  const set = (value: number) => { haptic.tap(); setTyping(false); input.current?.blur(); setW({ ...w, value }); };
  const swap = (by: LineWeight['by']) => {
    if (by === w.by) return;
    haptic.tap(); setTyping(false); input.current?.blur();
    const next = { ...w, by };
    // The same piece in the other words: 500 g <-> what it costs; back to grams on a round number.
    setW({ ...next, value: fitValue({ ...next, value: by === 's' ? piecePrice(good) : Math.round(pieceGrams(good) / 50) * 50 }) });
  };
  const text = grouped(w.value);
  return (
    <FlowSheet title={looseName(name)} onClose={onClose} head={(
      <div className="wsheet-head">
        {picture}
        <div className="grow"><h2>{looseName(name)}</h2><p>{t('1 kg narxi {sum}', { sum: som(w.kgSom) })}</p></div>
        <button type="button" className="wsheet-x" aria-label={t('Yopish')} onClick={onClose}><Icon as={X} size={20} /></button>
      </div>
    )}>
      {/* A tap on a button must not take the focus first: the keyboard would close, the sheet would move and the tap would miss. */}
      <div className="wsheet" onMouseDown={e => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
        <div className="wtabs" role="group" aria-label={t('Qanday tanlaysiz?')}>
          <button type="button" aria-pressed={w.by === 'g'} onClick={() => swap('g')}>{t('Gramm')}</button>
          <button type="button" aria-pressed={w.by === 's'} onClick={() => swap('s')}>{t('Summa')}</button>
        </div>
        <div className="wpick">
          <button type="button" className="wstep" aria-label={t('Kamaytirish')} disabled={w.value <= min} onClick={() => set(stepValue(good, -1) ?? min)}><Icon as={Minus} size={24} /></button>
          <div className="wvalue">
            <label className={w.by === 's' && w.value >= 100_000 ? 'long' : undefined}>
              <input ref={input} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="done" aria-label={w.by === 'g' ? t('Necha gramm') : t('Necha so‘m')} aria-invalid={low || high}
                style={{ width: `${(text.replace(/\D/g, '').length || 1) * 0.6 + (text.match(/\s/g)?.length ?? 0) * 0.28 + 0.06}em` }} value={text}
                onFocus={e => { setTyping(true); e.currentTarget.select(); }} onBlur={() => setTyping(false)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                onChange={e => setW({ ...w, value: Number(e.target.value.replace(/\D/g, '').slice(0, 7)) })} />
              <span>{w.by === 'g' ? t('g') : t('so‘m')}</span>
            </label>
            <p className={low || high ? 'bad' : undefined} role={low || high ? 'alert' : undefined}>
              {low ? t('Eng kami {value}', { value: say(w.by, min) }) : high ? t('Eng ko‘pi {value}', { value: say(w.by, max) })
                : w.by === 'g' ? som(piecePrice(w)) : t('{weight} atrofida', { weight: weightText(pieceGrams(w)) })}
            </p>
          </div>
          <button type="button" className="wstep" aria-label={t('Ko‘paytirish')} disabled={w.value >= max} onClick={() => set(stepValue(good, 1) ?? max)}><Icon as={Plus} size={24} /></button>
        </div>
        {!typing && (
          <div className="wquick">
            {QUICK[w.by].filter(v => v >= min && v <= max).map(v => <button key={v} type="button" aria-pressed={v === w.value} onClick={() => set(v)}>{w.by === 'g' ? weightText(v) : grouped(v)}</button>)}
          </div>
        )}
        {/* Too little (or too much) never ends in a dead button: it offers the nearest piece the shop does sell. */}
        <FlowButton label={low || high ? t('{value} qo‘shish', { value: say(w.by, good.value) }) : t('Savatga')} {...(low || high ? {} : { sum: som(piecePrice(good)) })} onClick={() => { haptic.success(); onDone(good); }} />
      </div>
    </FlowSheet>
  );
}
