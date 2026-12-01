import { Download, X } from 'lucide-react';
import { closePlayStrip, openPlayStore, usePlayOffer } from '../lib/playStore';
import { haptic } from '../lib/telegram';
import { t } from '../i18n';
import { Icon } from './ui';

/** Home header, Android phones in Telegram only: one thin line that opens the app's Play Market page; the cross puts it away for a week. */
export function PlayStrip() {
  const { strip } = usePlayOffer();
  if (!strip) return null;
  return (
    <div className="play-strip">
      <button type="button" className="play-strip-go" onClick={() => { haptic.tap(); openPlayStore(); }}>
        <Icon as={Download} size={20} /><span>{t('Ilovani Play Marketdan yuklash')}</span>
      </button>
      <button type="button" className="play-strip-x" onClick={closePlayStrip} aria-label={t('Yopish')}><Icon as={X} size={18} /></button>
    </div>
  );
}
