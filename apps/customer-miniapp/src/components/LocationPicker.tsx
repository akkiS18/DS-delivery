import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { MapPin, Pencil } from 'lucide-react';
import { t } from '../i18n';
import { locateBest } from '../lib/locate';
import { roundPoint, type LatLng, type MapState } from '../lib/mapConfig';
import { pushBackHandler } from '../lib/telegram';
import { hasErrors, validateAddress } from '../lib/validation';
import { Button, Icon, Sheet, Spinner } from './ui';

// The map library is large: it is fetched only when the map picker is opened, never with the first screen.
const MapPicker = lazy(() => import('./MapPicker'));

export interface LocationPickerProps {
  value: LatLng | null;
  addressText: string;
  saving?: boolean;
  onSave: (res: { addressText: string; lat: number | null; lng: number | null }) => void | Promise<void>;
  onCancel: () => void;
  onState?: (s: MapState) => void;
}

/** A failed download of the map code (offline, old cache) must not break the checkout: fall back to a clean address sheet. */
class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('[map] code failed to load', err); this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function OfflineAddressFallback({ value, addressText, saving, onSave, onCancel }: LocationPickerProps) {
  const [text, setText] = useState(addressText);
  const [coords, setCoords] = useState<LatLng | null>(value);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => pushBackHandler(onCancel), [onCancel]);

  const errors = validateAddress({ addressText: text, lat: null, lng: null });

  const locate = () => {
    if (!navigator.geolocation) { setNote(t('Joylashuvni aniqlab bo‘lmadi')); return; }
    setLocating(true);
    setNote('');
    locateBest({
      onFix: (fix, last) => {
        setCoords(roundPoint(fix));
        if (last) setLocating(false);
      },
      onProblem: p => {
        setLocating(false);
        setNote(p === 'denied' ? t('Joylashuvga ruxsat berilmadi') : t('Joylashuvni aniqlab bo‘lmadi'));
      },
    });
  };

  const submit = () => {
    setTouched(true);
    if (hasErrors(errors)) return;
    void onSave({ addressText: text.trim(), lat: coords?.lat ?? null, lng: coords?.lng ?? null });
  };

  return (
    <Sheet title={t('Yetkazish manzili')} onClose={onCancel}>
      <div className="stack">
        <div className="map-bs-addr">
          <label htmlFor="map-offline-addr">{t('Manzil (qo‘lda yozish)')}</label>
          <div className={`map-bs-addr-box ${touched && errors.addressText ? 'invalid' : ''}`}>
            <Icon as={MapPin} size={18} className="map-bs-addr-ico" />
            <input
              id="map-offline-addr"
              type="text"
              maxLength={500}
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder={t('Ko‘cha, uy, kvartira, mo‘ljal')}
            />
            <Icon as={Pencil} size={15} className="map-bs-addr-edit" />
          </div>
          {touched && errors.addressText && <div className="err">{errors.addressText}</div>}
        </div>
        <Button variant="secondary" loading={locating} onClick={locate}>
          <Icon as={MapPin} size={18} />
          {coords ? t('Joylashuv qo‘shildi') : t('Joylashuvni qo‘shish (ixtiyoriy)')}
        </Button>
        {note && <div className="err">{note}</div>}
        <div className="map-bs-actions">
          <Button variant="secondary" disabled={saving} onClick={onCancel}>{t('Bekor qilish')}</Button>
          <Button loading={saving} onClick={submit}>{t('Saqlash')}</Button>
        </div>
      </div>
    </Sheet>
  );
}

export function LocationPicker(props: LocationPickerProps) {
  const [failed, setFailed] = useState(false);

  if (failed) return <OfflineAddressFallback {...props} />;

  return (
    <Guard onFail={() => { setFailed(true); props.onState?.('failed'); }}>
      <Suspense fallback={<div className="map-overlay map-loading"><Spinner /></div>}>
        <MapPicker
          value={props.value}
          addressText={props.addressText}
          saving={props.saving}
          onSave={props.onSave}
          onCancel={props.onCancel}
          onState={s => {
            props.onState?.(s);
            if (s === 'failed') setFailed(true);
          }}
        />
      </Suspense>
    </Guard>
  );
}
