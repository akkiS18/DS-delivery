import { MapPin, MessageCircle, Phone, ShoppingBag } from 'lucide-react';
import { FlowLink, FlowSheet } from './Flow';
import { Icon } from './ui';
import { clock, som } from '../lib/format';
import { formatPhone } from '../lib/validation';
import type { OrderView } from '../lib/types';
import { textOf } from '../i18n';

/** Everything about the order that the big screen leaves out: dishes, sums, address, and the ways out (call, write, cancel). */
export function OrderInfoSheet({ o, onClose, onWrite, onCancel }: { o: OrderView; onClose: () => void; onWrite: () => void; onCancel: (() => void) | null }) {
  const t = textOf(o.restaurantKind);
  const pickup = o.deliveryMode === 'PICKUP';
  const line = o.platformLine?.chargedSom ?? 0;
  // A price is known for a DS courier and, by the km tariff, for a taxi. Paid by card it is in the sum; paid at the door it stands apart.
  const fee = o.delivery.feeSom, onCard = o.delivery.onCardSom, left = o.delivery.doorSom ?? 0;
  const atDoor = onCard === undefined && fee !== null && (o.delivery.note === 'TAXI_TARIFF' || o.delivery.payAtDoor === true);
  const inTotal = onCard ?? (fee !== null && !atDoor ? fee : 0);
  return (
    <FlowSheet title={t('Buyurtma #{code}', { code: o.code })} onClose={onClose}>
      <p className="fsheet-p" style={{ marginTop: -8 }}>{o.restaurantName}, {clock(o.createdAt)}{o.isTest ? ' • TEST' : ''}</p>
      {o.items.map((it, i) => <div key={i} className="fsum"><span>{it.grams ? it.name : `${it.quantity} × ${it.name}`}</span><span className="mono">{som(it.subtotalSom)}</span></div>)}
      {line > 0 && <div className="fsum soft"><span>{t('Platforma xizmati')}</span><span className="mono">{som(line)}</span></div>}
      {inTotal > 0 && <div className="fsum soft"><span>{t('Yetkazish')}</span><span className="mono">{som(inTotal)}</span></div>}
      <div className="fsum total"><span>{t('Jami')}</span><span className="mono">{som(o.foodTotalSom + inTotal)}</span></div>
      {fee === null && !pickup && o.deliveryMode !== 'SELF' && <p className="fsheet-p">{t('Yo‘l haqi bunga kirmaydi, uni kuryerga berasiz.')}</p>}
      {atDoor && <p className="fsheet-p">{t('Yo‘l haqi {sum}, uni kuryerga berasiz.', { sum: som(fee) })}</p>}
      {left > 0 && <p className="fsheet-p">{t('Farqini kuryerga berasiz: {sum}', { sum: som(left) })}</p>}
      <div className="oi-line"><Icon as={pickup ? ShoppingBag : MapPin} size={20} /><span>{pickup ? (o.pickupAddress ? `${t('O‘zim olib ketaman')}: ${o.pickupAddress}` : t('O‘zim olib ketaman')) : o.address}</span></div>
      {o.phone && <div className="oi-line"><Icon as={Phone} size={20} /><span className="mono">{formatPhone(o.phone)}</span></div>}
      {o.restaurantAccepted && !o.cancel.allowed && !['DELIVERED', 'CANCELLED', 'EXPIRED', 'PAYMENT_PENDING', 'CANCELLATION_REQUESTED'].includes(o.stage) && (
        <p className="fsheet-p">{t('Restoran buyurtmani qabul qilgan, endi uni ilovadan bekor qilib bo‘lmaydi. Jiddiy sabab bo‘lsa, restoranga qo‘ng‘iroq qiling.')}</p>
      )}
      <div className="fsheet-acts">
        {o.restaurantPhone && <FlowLink icon={Phone} label={t('Restoranga qo‘ng‘iroq')} href={`tel:${o.restaurantPhone.replace(/[^\d+]/g, '')}`} />}
        <FlowLink icon={MessageCircle} label={t('Muammo bormi? Yozing')} onClick={onWrite} />
        {onCancel && <FlowLink bad label={o.cancel.kind === 'REFUND_REQUEST' ? t('Bekor qilishni so‘rash') : t('Buyurtmani bekor qilish')} onClick={onCancel} />}
      </div>
    </FlowSheet>
  );
}
