import { RefreshCw, X } from 'lucide-react';
import { hideUpdateStrip, openPlayForUpdate, useAppUpdate } from '../lib/appUpdate';
import { haptic } from '../lib/telegram';
import { useApp } from '../state';
import { t } from '../i18n';
import { Button, Icon } from './ui';

/** Home header, APK only, when Play has a newer version: one line that opens Play Market; the cross puts it away for a few days. */
export function UpdateStrip() {
  const { config } = useApp();
  const { strip, latest } = useAppUpdate(config);
  if (!strip || latest === null) return null;
  return (
    <div className="play-strip update-strip">
      <button type="button" className="play-strip-go" onClick={() => { haptic.tap(); openPlayForUpdate(); }}>
        <Icon as={RefreshCw} size={20} /><span>{t('Yangi versiya bor — yangilash')}</span>
      </button>
      <button type="button" className="play-strip-x" onClick={() => hideUpdateStrip(latest)} aria-label={t('Yopish')}><Icon as={X} size={18} /></button>
    </div>
  );
}

/** The whole screen when this version is older than the allowed minimum: only the way to Play Market. */
export function UpdateWall() {
  return (
    <div className="page">
      <div className="openintg update-wall" role="alert">
        <div className="big" aria-hidden><Icon as={RefreshCw} size={44} /></div>
        <h2>{t('Ilovani yangilang')}</h2>
        <p>{t('Bu versiya eskirgan. Buyurtma berish uchun Play Marketdan yangi versiyani o‘rnating.')}</p>
        <Button onClick={openPlayForUpdate}>{t('Yangilash')}</Button>
      </div>
    </div>
  );
}
