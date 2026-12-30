import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CreditCard, Info, Send } from 'lucide-react';
import { ChatThreadSkeleton } from '../components/Skeletons';
import { Button, ErrorBox, Icon, Sheet } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { clock, newKey } from '../lib/format';
import type { Route } from '../lib/router';
import { TICKET_MAX } from '../lib/support';
import type { FeedbackThread, PlaceKind } from '../lib/types';
import { useApp } from '../state';
import { textOf } from '../i18n';

const POLL_MS = 5_000;

/**
 * The customer and the restaurant about the food (docs/PLAN_FEEDBACK.md). With [id] an existing conversation; with an order or a restaurant the screen is
 * already the chat and the first message opens it. The restaurant never sees who writes; money questions go to DS with one button.
 */
export function Feedback({ id, orderId, restaurantId, go }: { id?: string | undefined; orderId?: string | undefined; restaurantId?: string | undefined; go: (r: Route, o?: { replace?: boolean }) => void }) {
  const { toast } = useApp();
  const [thread, setThread] = useState<FeedbackThread | null>(null);
  const [about, setAbout] = useState<{ name: string; code: string | null; kind: PlaceKind | undefined } | null>(null); // a conversation that has not started yet
  const t = textOf(thread?.chat.restaurantKind ?? about?.kind);
  const [error, setError] = useState<ApiError | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState(false);
  const key = useRef<string | null>(null); // one key per unsent draft: a retry of the same text is a duplicate, not a second message
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      if (id) setThread(await api.feedbackThread(id, signal));
      else {
        const { options } = await api.feedback(signal);
        const order = options.orders.find(o => o.id === orderId);
        const place = options.restaurants.find(r => r.id === restaurantId);
        const open = order?.chatId ?? place?.chatId;
        if (open) { go({ name: 'feedback', id: open }, { replace: true }); return; }
        if (!order && !place) { setError(new ApiError(404, 'NOT_FOUND')); return; }
        setAbout(order ? { name: order.restaurantName, code: order.code, kind: order.restaurantKind } : { name: place!.name, code: null, kind: place!.kind });
      }
      setError(null);
    } catch (e) { if ((e as { name?: string }).name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError(0, 'NETWORK')); }
  }, [id, orderId, restaurantId, go]);
  useEffect(() => { const ac = new AbortController(); void load(ac.signal); return () => ac.abort(); }, [load]);
  useEffect(() => {
    if (!id) return;
    let timer: number | undefined;
    const stop = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; };
    const start = () => { stop(); timer = window.setInterval(() => void load(), POLL_MS); };
    const vis = () => { if (document.hidden) stop(); else { void load(); start(); } };
    document.addEventListener('visibilitychange', vis);
    if (!document.hidden) start();
    return () => { document.removeEventListener('visibilitychange', vis); stop(); };
  }, [id, load]);
  const n = thread?.messages.length ?? 0;
  useEffect(() => { if (n > 0) end.current?.scrollIntoView?.({ block: 'end' }); }, [n]);

  if (!thread && !about) return error ? <div className="page"><ErrorBox error={error} onRetry={() => void load()} /></div> : <ChatThreadSkeleton />;
  const name = thread?.chat.restaurantName ?? about!.name;
  const code = thread ? thread.chat.orderCode : about!.code;
  const closed = !!thread && thread.chat.status !== 'OPEN';

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    key.current ??= newKey();
    setBusy(true);
    try {
      if (id) { await api.sendFeedback(id, body, key.current); key.current = null; setText(''); await load(); }
      else {
        const r = await api.openFeedback(orderId ? { orderId } : { restaurantId: restaurantId! }, body, key.current);
        toast(t('Restoranga yuborildi'));
        go({ name: 'feedback', id: r.chatId }, { replace: true });
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CHAT_CLOSED') { toast(t('Bu suhbat yopilgan')); await load(); }
      else toast(e instanceof ApiError && e.code === 'CHAT_TOO_MANY' ? t('Javob kelguncha biroz kuting') : e instanceof ApiError && e.status === 429 ? t('Biroz kuting va qayta urinib ko‘ring') : t('Yuborib bo‘lmadi. Qayta urinib ko‘ring'));
    } finally { setBusy(false); }
  };
  const askRefund = async () => {
    if (!id || busy) return;
    setBusy(true);
    try { const r = await api.askRefund(id); toast(t('So‘rovingiz DSga yuborildi')); go({ name: 'ticket', id: r.ticketId }); }
    catch { toast(t('Yuborib bo‘lmadi. Qayta urinib ko‘ring')); }
    finally { setBusy(false); setRefund(false); }
  };

  return (
    <>
    <header className="screen-head chat-head">
      <button type="button" className="round-back" onClick={() => go({ name: 'support' })} aria-label={t('Ortga')}><Icon as={ChevronLeft} size={22} /></button>
      <div className="grow chat-head-text"><h1>{name}</h1><span>{code ? `#${code} • ` : ''}{t('taom haqida')}</span></div>
    </header>
    <div className="page chat">
      {error && <div className="banner warn" role="status">{t('Yangilab bo‘lmadi. Oxirgi ma’lumot ko‘rsatilmoqda.')}</div>}
      <div className="banner notice"><Icon as={Info} size={18} /><span>{t('Bu yozuvni restoran o‘qiydi. Ismingiz va raqamingiz ko‘rsatilmaydi.')}</span></div>
      {id && code && !closed && (
        <button type="button" className="opick" onClick={() => setRefund(true)}>
          <span className="row between"><span className="row bold" style={{ gap: 8 }}><Icon as={CreditCard} size={18} />{t('Pulni qaytarishni so‘rash (DSga)')}</span><Icon as={ChevronRight} size={18} /></span>
        </button>
      )}
      <div className="bubbles" role="log" aria-live="polite" aria-label={t('Yozishma')}>
        {thread?.messages.map(m => (
          <div key={m.id} className={`bubble ${m.from === 'CUSTOMER' ? 'mine' : 'theirs'}`}>
            {m.from !== 'CUSTOMER' && <div className="who">{name}</div>}
            <div className="txt">{m.text}</div>
            <div className="at">{clock(m.at)}{m.from === 'CUSTOMER' && m.seen ? ` • ${t('o‘qildi')}` : ''}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {closed
        ? (
          <div className="stack">
            <div className="banner" role="status">{t('Bu suhbat DS yordam xizmatiga o‘tkazildi. Javob o‘sha yerda bo‘ladi.')}</div>
            <Button onClick={() => go(thread!.chat.ticketId ? { name: 'ticket', id: thread!.chat.ticketId } : { name: 'support' })}>{t('DS bilan suhbatni ochish')}</Button>
          </div>
        )
        : (
          <form className="composer" onSubmit={e => { e.preventDefault(); void send(); }}>
            <textarea className="input" rows={1} maxLength={TICKET_MAX} value={text} placeholder={t('Xabar yozing…')} aria-label={t('Xabar')} autoFocus={!id}
              onChange={e => { setText(e.target.value); key.current = null; }} />
            <button type="submit" className="send-fab" disabled={busy || !text.trim()} aria-label={t('Yuborish')} aria-busy={busy || undefined}>
              {busy ? <span className="spinner" style={{ width: 20, height: 20, margin: 0, borderWidth: 2 }} /> : <Icon as={Send} size={22} />}
            </button>
          </form>
        )}
    </div>
    {refund && (
      <Sheet title={t('Pulni qaytarishni so‘raysizmi?')} onClose={() => setRefund(false)}>
        <p className="sub">{t('Pul masalasini DS hal qiladi. Bu yozishma DSga yuboriladi va siz bilan o‘sha yerda bog‘lanishadi.')}</p>
        <div className="stack">
          <Button loading={busy} onClick={() => void askRefund()}>{t('DSga yuborish')}</Button>
          <Button variant="ghost" onClick={() => setRefund(false)}>{t('Yopish')}</Button>
        </div>
      </Sheet>
    )}
    </>
  );
}
