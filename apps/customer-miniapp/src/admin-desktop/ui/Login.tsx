import { useEffect, useRef, useState, type FormEvent } from 'react';
import { failText } from '../core/errors';
import type { Store } from '../core/store';
import { Icon } from './icons';
import { Kbd, WindowButtons } from './parts';

const RESEND_S = 60;
const LAST_ID = 'ds-admin-telegram-id';

/** The same sign-in as on the phone: Telegram ID, then the 6-digit code from the bot. The session itself is kept by Windows (DPAPI), never here. */
export function Login({ store }: { store: Store }): JSX.Element {
  const [id, setId] = useState(() => localStorage.getItem(LAST_ID) ?? '');
  const [minutes, setMinutes] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, [minutes]);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const send = async (): Promise<void> => {
    if (busy || !/^\d{1,20}$/.test(id)) return;
    setBusy(true); setError(null);
    const r = await store.api.post<{ validMinutes: number }>('/auth/request-code', { telegramUserId: id });
    setBusy(false);
    if (!r.ok) { setError(r.status === 0 || r.status === 429 ? failText(r) : 'Sörov bajarilmadi. Telegram ID ni tekşirib, qayta urinib köring.'); return; }
    localStorage.setItem(LAST_ID, id);
    setMinutes(r.data.validMinutes); setCode(''); setWait(RESEND_S);
  };
  const enter = async (value: string): Promise<void> => {
    if (busy || value.length !== 6) return;
    setBusy(true); setError(null);
    const r = await store.api.post<{ signedIn: boolean }>('/auth/verify', { telegramUserId: id, code: value });
    setBusy(false);
    if (r.ok) { store.signedIn(); return; }
    setCode('');
    setError(r.status === 401 ? 'Kod notöğri yoki muddati ötgan.' : failText(r));
    field.current?.focus();
  };
  const submit = (e: FormEvent): void => { e.preventDefault(); void (minutes === null ? send() : enter(code)); };

  return (
    <div className="login">
      <div className="side" aria-hidden="true">
        <svg viewBox="0 0 760 760" preserveAspectRatio="xMidYMid slice">
          <g className="streets"><path d="M-20 90 170 330 300 460 520 700 600 800M-20 420 180 250 350 110 480-20M60 780 230 560 420 390 640 210 780 60M300-20 470 170 620 330 780 470M-20 620 120 520 330 640 500 780M350 110 470 170 560 90 700 180M180 250 250 330 360 300 420 390M520 700 640 600 780 640M230 560 300 460" /></g>
          <path className="way-edge" d="M170 395 230 325 300 285 352 230 384 255 398 237 518 288 565 240" /><path className="way" d="M170 395 230 325 300 285 352 230 384 255 398 237 518 288 565 240" />
          <circle cx="170" cy="395" r="17" className="from" /><circle cx="565" cy="240" r="12" className="to" />
        </svg>
      </div>
      <div className="drag"><WindowButtons host={store.host} /></div>
      <form onSubmit={submit}>
        <span className="logo">DS</span>
        <h1>DS Admin</h1>
        {minutes === null ? <>
          <p>Telegram ID ni yozing, botdan kod keladi.</p>
          <label htmlFor="tid">Telegram ID</label>
          <input id="tid" ref={field} inputMode="numeric" autoComplete="off" value={id} onChange={e => setId(e.target.value.replace(/\D/g, '').slice(0, 20))} />
        </> : <>
          <p>Telegramga 6 xonali kod yuborildi. U {minutes} daqiqa amal qiladi.</p>
          <label htmlFor="tcode">Kod</label>
          <input id="tcode" ref={field} className="code" inputMode="numeric" autoComplete="one-time-code" value={code} disabled={busy}
            onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) void enter(v); }} />
        </>}
        {error && <div className="fail" role="alert">{error}</div>}
        <button type="submit" className="btn primary big" disabled={busy || (minutes === null ? !id : code.length !== 6)}>{busy ? 'Kuting…' : minutes === null ? 'Kod yuboriş' : 'Kiriş'}</button>
        {minutes !== null && <div className="row">
          <button type="button" className="link" disabled={wait > 0 || busy} onClick={() => void send()}>{wait > 0 ? `Kodni qayta yuboriş (${wait})` : 'Kodni qayta yuboriş'}</button>
          <button type="button" className="link" disabled={busy} onClick={() => { setMinutes(null); setError(null); }}>ID ni özgartiriş</button>
        </div>}
        <p className="hint">Kod DS Delivery botidagi Telegram çatingizga keladi. Bot bilan avval /start bosilgan bölişi kerak.</p>
        <p className="hint lock"><Icon n="lock" s={18} /><span>Bu kompyuterda bir marta kirasiz, keyin ilova özi oçiladi. Joyingizdan turganda <Kbd>Win L</Kbd> bosing.</span></p>
      </form>
    </div>
  );
}
