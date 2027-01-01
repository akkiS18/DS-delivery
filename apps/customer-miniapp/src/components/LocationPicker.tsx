import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, MapPin, RotateCw } from 'lucide-react';
import { t } from '../i18n';
import { locateBest } from '../lib/locate';
import { chosenPoint, roundPoint, type LatLng, type MapState } from '../lib/mapConfig';
import { pushBackHandler } from '../lib/telegram';
import { hasErrors, validateAddress } from '../lib/validation';
import { FlowButton, FlowLink } from './Flow';
import { Icon, Spinner } from './ui';

// The map library is large: it is fetched only when the map picker is opened, never with the first screen.
const MapPicker = lazy(() => import('./MapPicker'));

export interface LocationPickerProps {
  value: LatLng | null;
  addressText: string;
  saving?: boolean;
  onSave: (res: { addressText: string; lat: number | null; lng: number | null }) => void | Promise<void>;
  onCancel: () => void;
  onState?: (s: MapState) => void;
  /** "Save it for next time" (checkout only; without onKeep the switch is not shown: the profile always saves). */
  keep?: boolean;
  onKeep?: (keep: boolean) => void;
}

/** The switch under the address field, the same on the map and on the page without a map. */
export function KeepSwitch({ keep, onKeep }: Pick<LocationPickerProps, 'keep' | 'onKeep'>) {
  if (!onKeep) return null;
  return <label className="switchrow mapf-keep"><span>{t('Keyingi safar uchun saqlash')}</span><input type="checkbox" role="switch" checked={keep ?? true} onChange={e => onKeep(e.target.checked)} /><span className="switch" aria-hidden /></label>;
}

/** A failed download of the map code (offline, old cache) must not break the checkout: fall back to a clean address sheet. */
class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('[map] code failed to load', err); this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** The map could not be shown: the address in words is enough, the courier calls. */
function OfflineAddressFallback({ value, addressText, saving, onSave, onCancel, keep, onKeep, onRetry }: LocationPickerProps & { onRetry: () => void }) {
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

  const ok = !hasErrors(errors);
  const submit = () => {
    setTouched(true);
    if (!ok) { document.getElementById('map-offline-addr')?.focus(); return; }
    void onSave({ addressText: text.trim(), lat: coords?.lat ?? null, lng: coords?.lng ?? null });
  };

  return (
    <div className="map-overlay map-flow mapf-text" role="dialog" aria-modal="true" aria-label={t('Manzilni yozing')}>
      <button type="button" className="mapf-round" onClick={onCancel} aria-label={t('Yopish')}><Icon as={ArrowLeft} size={22} /></button>
      <h1>{t('Manzilni yozing')}</h1>
      <p>{t('Xarita ochilmadi. Manzilni yozsangiz ham bo‘ladi, kuryer telefon qilib topadi.')}</p>
      <input id="map-offline-addr" className={`mapf-field ${touched && !ok ? 'bad' : ''}`} type="text" maxLength={500} value={text} onChange={e => setText(e.target.value)}
        aria-label={t('Manzil (qo‘lda yozish)')} placeholder={t('Uy, kvartira yoki mo‘ljal')} />
      {touched && errors.addressText && <div className="ferr" role="alert">{errors.addressText}</div>}
      <button type="button" className="mapf-locate" disabled={locating} onClick={locate}>
        <Icon as={coords ? Check : MapPin} size={20} />{coords ? t('Joylashuv qo‘shildi') : locating ? t('Aniq joylashuv olinmoqda…') : t('Joylashuvimni qo‘shish')}
      </button>
      {note && <div className="ferr" role="status">{note}</div>}
      <KeepSwitch {...(onKeep ? { keep: keep ?? true, onKeep } : {})} />
      <div className="mapf-end">
        <FlowButton tone={ok ? 'go' : 'wait'} busy={saving ?? false} label={ok ? t('Shu manzilni saqlash') : t('Manzilni yozing')} onClick={submit} />
        <FlowLink icon={RotateCw} label={t('Xaritani qayta ochish')} onClick={onRetry} />
      </div>
    </div>
  );
}

export function LocationPicker(given: LocationPickerProps) {
  const props = { ...given, value: chosenPoint(given.value) }; // an address saved by an older app may still hold the middle of the town
  const [failed, setFailed] = useState(false);

  if (failed) return <OfflineAddressFallback {...props} onRetry={() => { setFailed(false); props.onState?.('loading'); }} />;

  return (
    <Guard onFail={() => { setFailed(true); props.onState?.('failed'); }}>
      <Suspense fallback={<div className="map-overlay map-loading"><Spinner /></div>}>
        <MapPicker
          value={props.value}
          addressText={props.addressText}
          saving={props.saving}
          {...(props.onKeep ? { keep: props.keep ?? true, onKeep: props.onKeep } : {})}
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
