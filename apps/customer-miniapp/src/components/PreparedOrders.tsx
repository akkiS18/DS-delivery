import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { describeCheckoutError } from '../lib/checkoutErrors';
import { ApiError } from '../lib/apiError';
import { som } from '../lib/format';
import type { Route } from '../lib/router';
import { haptic } from '../lib/telegram';
import type { PreparedOrder } from '../lib/types';
import { t, T, textOf } from '../i18n';
import { Button } from './ui';

/**
 * An order the DS administrator put together after a phone call. There is no order yet and the restaurant knows nothing: "Tasdiqlayman" makes it.
 * Quiet when there is none, and with an older server that has no such address.
 */
export function PreparedOrders({ go, pollMs }: { go: (r: Route) => void; pollMs?: number }) {
  const [list, setList] = useState<PreparedOrder[]>([]);
  const [busy, setBusy] = useState<{ id: string; yes: boolean } | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const load = useCallback(() => api.preparedOrders().then(r => setList(r.prepared), () => undefined), []);
  useEffect(() => {
    void load();
    const again = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', again);
    const timer = pollMs ? window.setInterval(again, pollMs) : undefined;
    return () => { document.removeEventListener('visibilitychange', again); window.clearInterval(timer); };
  }, [load, pollMs]);

  const answer = async (p: PreparedOrder, yes: boolean) => {
    if (busy) return;
    setBusy({ id: p.id, yes }); setProblem(null);
    try {
      if (yes) {
        const { order } = await api.confirmPrepared(p.id);
        haptic.success();
        go({ name: 'order', id: order.id });
        return;
      }
      await api.declinePrepared(p.id);
      setList(l => l.filter(x => x.id !== p.id));
    } catch (e) {
      haptic.error();
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'TAYYOR_BUYURTMA_ESKIRGAN') { setList(l => l.filter(x => x.id !== p.id)); return; }
      setProblem({ id: p.id, text: code === 'NARX_OZGARGAN' ? t('Narx o‘zgardi. Yangisini tayyorlab beramiz.') : describeCheckoutError(e, p.restaurantKind).message });
    } finally { setBusy(null); }
  };

  return <>{list.map(p => {
    const food = p.lines.reduce((n, l) => n + l.subtotalSom, 0);
    return (
      <section key={p.id} className="ocard prepared" aria-label={t('Siz uchun buyurtma tayyorlandi')}>
        <h2>{t('Siz uchun buyurtma tayyorlandi')}</h2>
        <div className="ocard-name">{p.restaurantName}</div>
        <ul>
          {p.lines.map((l, i) => <li key={i}><span>{l.quantity} × {l.name}</span><b className="mono">{som(l.subtotalSom)}</b></li>)}
          {p.totalSom > food && <li><span>{t('Platforma xizmati')}</span><b className="mono">{som(p.totalSom - food)}</b></li>}
          {p.deliveryFeeSom !== null && <li><span>{t('Yetkazish')}</span><b className="mono">{som(p.deliveryFeeSom)}</b></li>}
          <li className="sum"><span>{t('Jami, naqd')}</span><b className="mono">{som(p.totalSom + (p.deliveryFeeSom ?? 0))}</b></li>
        </ul>
        {p.delivery === 'TAXI' && p.deliveryFeeSom === null && <div className="ocard-sub">{t('Yo‘l haqi alohida')}</div>}
        <div className="ocard-sub">{p.address ?? t('O‘zingiz olib ketasiz')}</div>
        {problem?.id === p.id && <div className="banner warn" role="alert">{problem.text}</div>}
        <div className="prepared-acts">
          <Button loading={busy?.id === p.id && busy.yes} disabled={busy !== null} onClick={() => void answer(p, true)}>{t('Tasdiqlayman')}</Button>
          <Button variant="secondary" loading={busy?.id === p.id && !busy.yes} disabled={busy !== null} onClick={() => void answer(p, false)}>{t('Kerak emas')}</Button>
        </div>
        <div className="ocard-sub">{textOf(p.restaurantKind)(T('Tasdiqlaganingizdan keyin restoran tayyorlashni boshlaydi.'))}</div>
      </section>
    );
  })}</>;
}
