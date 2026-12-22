import { useState } from 'react';
import { MessageCircle, Utensils } from 'lucide-react';
import { Button, Icon, Sheet } from './ui';
import { clock } from '../lib/format';
import type { Route } from '../lib/router';
import type { FeedbackOptions } from '../lib/types';
import { t } from '../i18n';

/** "Nima haqida yozmoqchisiz?": the food goes to the restaurant, everything else to DS. Shown only when some restaurant can receive it. */
export function TopicSheet({ options, go, onClose }: { options: FeedbackOptions; go: (r: Route) => void; onClose: () => void }) {
  const [step, setStep] = useState<'topic' | 'order' | 'restaurant'>('topic');
  if (step === 'topic') return (
    <Sheet title={t('Nima haqida yozmoqchisiz?')} onClose={onClose}>
      <div className="stack">
        <button type="button" className="opick" onClick={() => setStep(options.orders.length > 0 ? 'order' : 'restaurant')}>
          <span className="row bold" style={{ gap: 8 }}><Icon as={Utensils} size={20} />{t('Taom haqida')}</span>
          <span className="sub small">{t('Mazasi, sovuq keldi, kam solingan. Restoran javob beradi')}</span>
        </button>
        <button type="button" className="opick" onClick={() => go({ name: 'supportNew' })}>
          <span className="row bold" style={{ gap: 8 }}><Icon as={MessageCircle} size={20} />{t('Ilova, yetkazish yoki to‘lov haqida')}</span>
          <span className="sub small">{t('DS jamoasi javob beradi')}</span>
        </button>
      </div>
    </Sheet>
  );
  if (step === 'order') return (
    <Sheet title={t('Qaysi buyurtma haqida?')} onClose={onClose}>
      <div className="stack">
        {options.orders.map(o => (
          <button key={o.id} type="button" className="opick" onClick={() => go(o.chatId ? { name: 'feedback', id: o.chatId } : { name: 'feedback', orderId: o.id })}>
            <span className="bold">{o.restaurantName} • #{o.code}</span>
            <span className="opick-items">{o.items}</span>
            <span className="sub small">{t('{time} da yetkazildi', { time: clock(o.deliveredAt) })}</span>
          </button>
        ))}
        <p className="sub small">{t('Oxirgi 3 kunda yetkazilgan buyurtmalar.')}</p>
        <Button variant="ghost" onClick={() => setStep('restaurant')}>{t('Buyurtmasiz yozish')}</Button>
      </div>
    </Sheet>
  );
  return (
    <Sheet title={t('Qaysi restoranga yozasiz?')} onClose={onClose}>
      <div className="stack">
        {options.restaurants.map(r => (
          <button key={r.id} type="button" className="opick" onClick={() => go(r.chatId ? { name: 'feedback', id: r.chatId } : { name: 'feedback', restaurantId: r.id })}><span className="bold">{r.name}</span></button>
        ))}
      </div>
    </Sheet>
  );
}
